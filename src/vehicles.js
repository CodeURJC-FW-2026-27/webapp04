import { MongoClient, ObjectId } from 'mongodb'; // Import the MongoClient and ObjectId classes from the mongodb package

export const UPLOADS_FOLDER = './uploads'; // Folder where the vehicle and offer images are stored
export const PAGE_SIZE = 6; // Number of vehicles of each page of the catalog (the first one and each one loaded by the infinite scroll)

const MONGODB_URL = process.env.MONGODB_URL || 'mongodb://localhost:27017'; // MongoDB server, can be changed with the MONGODB_URL environment variable

const client = new MongoClient(MONGODB_URL); // Create a new MongoClient instance with the connection string of the MongoDB server
await client.connect();  // Connect to the MongoDB server (this await is outside any function, so the app waits for it before starting)

const db = client.db('ijam_motors'); // Get a reference to the 'ijam_motors' database or if it doesn't exist, create it (names cannot contain spaces)
// Get a reference to the 'Vehicles' collection or if it doesn't exist, create it.
// Each document is a vehicle, and its offers are stored inside it, in the "offers" array (each offer with its own _id)
const vehicles = db.collection('Vehicles');

// The functions are async because MongoDB answers later: "await" waits for the answer before going on

// --- Vehicles ---

// Finds a vehicle with exactly this brand and model (null if there is none), to avoid repeated vehicles
export async function findDuplicateVehicles(brand, model) {
    return await vehicles.findOne({brand: brand, model: model});
}

// Saves a new vehicle. The result has the id that MongoDB gives it (result.insertedId)
export async function addVehicle(vehicle) {
    return await vehicles.insertOne(vehicle);
}

// Changes the fields sent in the vehicle form ($set keeps the rest, like the offers).
// If the vehicle has offers, its lowest price is the one of the cheapest offer, not the one sent in the form
export async function updateVehicle(id, vehicleData) {
    const result = await vehicles.updateOne({ _id: new ObjectId(id) }, { $set: vehicleData });
    await updateVehicleLowestPrice(id);
    return result;
}

// Builds the MongoDB filter for the main page search, category and sidebar filters:
// every word typed by the user must appear in the brand or in the model (case insensitive),
// if a category is chosen, only the vehicles with that body type are included,
// the year must be inside the chosen range (each limit is optional),
// the fuel type must be one of the checked ones
// and the vehicle must have at least one offer that meets all the offer filters (price, mileage and site) at the same time.
// E.g. "?search=golf&bodyType=compact&priceMax=20000" gives this filter:
// { offers: { $elemMatch: { price: { $lte: 20000 } } }, bodyType: 'compact', $and: [{ $or: [{ brand: /golf/i }, { model: /golf/i }] }] }
function buildVehiclesFilter({ search, bodyType, yearFrom, yearTo, fuelType, priceMin, priceMax, maxKilometers, site } = {}) {
    const filter = {};

    const offerFilter = {};
    if (priceMin || priceMax) {
        offerFilter.price = {};
        if (priceMin) {
            offerFilter.price.$gte = priceMin;
        }
        if (priceMax) {
            offerFilter.price.$lte = priceMax;
        }
    }
    if (maxKilometers) {
        offerFilter.kilometers = { $lte: maxKilometers };
    }
    if (site && site.length > 0) {
        offerFilter.site = { $in: site };
    }
    if (Object.keys(offerFilter).length > 0) {
        // $elemMatch makes one same offer meet every condition, instead of one offer the price and another one the mileage
        filter.offers = { $elemMatch: offerFilter };
    }

    if (bodyType) {
        filter.bodyType = bodyType;
    }
    if (fuelType && fuelType.length > 0) {
        filter.fuelType = { $in: fuelType };
    }
    if (yearFrom || yearTo) {
        filter.year = {};
        if (yearFrom) {
            filter.year.$gte = yearFrom;
        }
        if (yearTo) {
            filter.year.$lte = yearTo;
        }
    }
    const words = (search || '').split(/\s+/).filter(word => word !== '');
    if (words.length > 0) {
        filter.$and = words.map(word => {
            // Special characters (like "." or "*") are escaped so they are searched as normal text
            const regex = new RegExp(word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
            return { $or: [{ brand: regex }, { model: regex }] };
        });
    }
    return filter;
}

// Gets the vehicles of one page of the catalog that match the search, category and filters.
// skip jumps over the vehicles of the previous pages and limit takes only the ones of this page
export async function getVehicles(criteria, page) {
    return await vehicles.find(buildVehiclesFilter(criteria))
        .sort({ _id: 1 }) // Always the same order, so a vehicle never appears on two pages
        .skip((page - 1) * PAGE_SIZE)
        .limit(PAGE_SIZE)
        .toArray(); // find gives a cursor, which is turned into an array with the vehicles
}

// Counts the vehicles that match the search, category and filters (all of them if there are none).
// The catalog uses it to know if there are more pages, and load_data.js to know if the database is empty
export async function countVehicles(criteria) {
    return await vehicles.countDocuments(buildVehiclesFilter(criteria));
}

// Gets a vehicle by its id, as it comes in the URL (null if it does not exist).
// The id is a text, so it is turned into an ObjectId, which is the type of the _id field in MongoDB
export async function getVehicle(id) {
    if (!ObjectId.isValid(id)) {
        return null; // The id does not have the format of a MongoDB id, so no vehicle can have it
    }
    return await vehicles.findOne({ _id: new ObjectId(id) });
}

// Deletes a vehicle by its id. Its offers are deleted with it, because they are inside the vehicle document
export async function deleteVehicle(id) {
    if (!ObjectId.isValid(id)) {
        return null; // Not a MongoDB id, so there is nothing to delete
    }
    return await vehicles.deleteOne({ _id: new ObjectId(id) });
}

// --- Offers (stored inside their vehicle, in the "offers" array) ---

// Recalculates the lowest price of a vehicle from its offers and saves it. It is called after creating, editing
// or deleting an offer and after editing the vehicle. If the vehicle has no offers, its price is not changed
async function updateVehicleLowestPrice(vehicleId) {
    const vehicle = await getVehicle(vehicleId);
    if (!vehicle) return;

    if (vehicle.offers && vehicle.offers.length > 0) {
        // map gives the list of prices, and the spread operator (...) passes them to Math.min as separate values
        const minPrice = Math.min(...vehicle.offers.map(o => Number(o.price)));
        await vehicles.updateOne(
            { _id: new ObjectId(vehicleId) },
            { $set: { lowestPrice: minPrice } }
        );
    }
}

// Adds an offer to a vehicle and returns its id (as a text). $push adds it at the end of the offers array.
// The offer gets its own id (new ObjectId()) so that it can be edited or deleted later
export async function addOfferToVehicle(vehicleId, offerData) {
    const newOffer = {
        _id: new ObjectId(),
        ...offerData
    };

    await vehicles.updateOne(
        { _id: new ObjectId(vehicleId) },
        { $push: { offers: newOffer } }
    );

    await updateVehicleLowestPrice(vehicleId);
    return newOffer._id.toString();
}

// Changes the fields of an offer of a vehicle. The filter finds the vehicle that has an offer with that id,
// and in "offers.$.price" the $ means "the offer of the array found by the filter"
export async function updateOfferInVehicle(vehicleId, offerId, updatedFields) {
    // { price: 9000, seller: 'Pepe' } -> { 'offers.$.price': 9000, 'offers.$.seller': 'Pepe' }
    const setFields = {};
    for (const [key, value] of Object.entries(updatedFields)) {
        setFields[`offers.$.${key}`] = value;
    }

    const result = await vehicles.updateOne(
        { _id: new ObjectId(vehicleId), 'offers._id': new ObjectId(offerId) },
        { $set: setFields }
    );

    await updateVehicleLowestPrice(vehicleId);
    return result;
}

// Deletes an offer of a vehicle: $pull removes from the offers array the element with that id
export async function deleteOfferFromVehicle(vehicleId, offerId) {
    const result = await vehicles.updateOne(
        { _id: new ObjectId(vehicleId) },
        { $pull: { offers: { _id: new ObjectId(offerId) } } }
    );

    await updateVehicleLowestPrice(vehicleId);
    return result;
}