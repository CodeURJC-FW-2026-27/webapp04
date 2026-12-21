/*
 * Routes of the web (Express router), grouped in sections:
 *   1. Shared helpers: texts of the stored values, select options, AJAX error answers and the message page
 *   2. Main page: catalog with search, categories, filters and infinite scroll
 *   3. Vehicles (main entity): create, edit, detail, delete and duplicate check
 *   4. Offers (secondary entity, stored inside their vehicle): create, edit, delete and duplicate check
 *   5. Images saved in the uploads folder
 */

import express from 'express';
import multer from 'multer';
import { findDuplicateVehicles, addVehicle, updateVehicle, getVehicle, getVehicles, countVehicles, deleteVehicle, addOfferToVehicle, updateOfferInVehicle, deleteOfferFromVehicle, UPLOADS_FOLDER, PAGE_SIZE } from './vehicles.js';
import fs from 'node:fs/promises';
import path from 'node:path';

// Image formats that browsers can show (photos in other formats, like HEIC from phones, would appear broken)
const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'];
const IMAGE_FORMAT_ERROR = 'La imagen debe estar en formato JPG, PNG, WEBP o GIF.';

// Saves the images sent in the vehicle and offer forms into the uploads folder.
// Files in other formats are not saved, and req.imageRejected lets the routes show the error.
// A route with upload.single('image') gets the file of the "image" field in req.file (req.file.filename is its name
// in the uploads folder) and the other fields of the form in req.body
const upload = multer({
    dest: UPLOADS_FOLDER,
    fileFilter: (req, file, callback) => {
        const isValidImage = IMAGE_TYPES.includes(file.mimetype);
        req.imageRejected = !isValidImage;
        callback(null, isValidImage);
    }
});

// Routes of the web, added to the app in app.js
const router = express.Router();
export default router;

// --- 1. Shared helpers ---

// Texts shown to the user for the fuel and body type values stored in the database
const FUEL_LABELS = { gasoline: 'Gasolina', diesel: 'Diésel', hybrid: 'Híbrido', electric: 'Eléctrico' };
const BODY_LABELS = { suv: 'SUV', sedan: 'Berlina', compact: 'Compacto', coupe: 'Coupé' };
const SITE_LABELS = { cochesnet: 'Coches.net', wallapop: 'Wallapop', milanuncios: 'Milanuncios', autoscout24: 'AutoScout24' };

// Adds to a vehicle the formatted texts that the views display
function toVehicleView(vehicle) {
    const offersCount = vehicle.offers ? vehicle.offers.length : 0;
    return {
        ...vehicle,
        fuelLabel: FUEL_LABELS[vehicle.fuelType],
        bodyLabel: BODY_LABELS[vehicle.bodyType],
        priceText: vehicle.lowestPrice.toLocaleString('es-ES'),
        offersText: offersCount + (offersCount === 1 ? ' oferta' : ' ofertas')
    };
}

// Options of a select of a form, from the labels of its values (e.g. FUEL_LABELS in the vehicle form or SITE_LABELS in
// the offer form), marking the value that is already chosen (when editing a vehicle)
function formOptions(labels, selectedValue = '') {
    return Object.entries(labels).map(([value, label]) => ({ value, label, selected: value === selectedValue }));
}

// Error answer for the AJAX requests made with public/js/ui.js (UI.fetchJSON / UI.request):
// { error: 'Readable message' } and, for validation errors, { errors: { field: 'message' } }.
// Successful answers send 200/201 with JSON, e.g. res.json({ redirect: '/vehicle/123' })
export function sendJsonError(res, status, message, errors) {
    const body = { error: message };
    if (errors && Object.keys(errors).length > 0) {
        body.errors = errors;
    }
    return res.status(status).json(body);
}

// Button of the message page. Every field is always set, so that Mustache does not take a missing one
// from the outer context. The primary button is dark, the others are outlined
function messageButton(url, text, icon = 'bi-arrow-left', primary = true) {
    return { url, text, icon, primary };
}

// Shows the shared message page as a confirmation (green icon) with the buttons to continue
function renderConfirmation(res, title, message, buttons) {
    return res.render('message', { pageTitle: 'Confirmación', title, message, buttons });
}

// Shows the shared message page as an error (red icon) with a button to the page where the user can continue
function renderError(res, status, message, redirectUrl, buttonText) {
    return res.status(status).render('message', {
        pageTitle: 'Error',
        isError: true,
        title: 'Ha ocurrido un error',
        message,
        buttons: [messageButton(redirectUrl, buttonText)]
    });
}

// --- 2. Main page: catalog with search, categories, filters and infinite scroll ---

// Mileage limits offered in the main page filter
const KILOMETER_LIMITS = [25000, 50000, 100000, 150000, 200000];

// Builds a main page URL that keeps the given search, category and filters (e.g. "/?search=golf&bodyType=compact")
function catalogUrl(criteria) {
    const params = new URLSearchParams();
    for (const [name, value] of Object.entries(criteria)) {
        // Lists (like several fuel types) are added once per value, and empty values are left out
        for (const item of [].concat(value)) {
            if (item !== '' && item !== null && item !== undefined) {
                params.append(name, item);
            }
        }
    }
    return params.size > 0 ? '/?' + params.toString() : '/';
}

// Reads a whole number from the URL (e.g. "?yearFrom=2018"). Missing, negative or wrong values are ignored (null)
function readNumber(value) {
    const number = Number(value);
    return typeof value === 'string' && value.trim() !== '' && Number.isInteger(number) && number >= 0 ? number : null;
}

// Reads a group of checkboxes from the URL (none, one or several values) and keeps only the allowed values
function readList(value, allowedValues) {
    const values = [].concat(value ?? []).filter(item => allowedValues.includes(item));
    return [...new Set(values)]; // Without repeated values
}

// Reads the search, category and sidebar filters of the main page from the URL (e.g. "?search=golf&bodyType=suv").
// Used by the main page and by the route that loads the next pages with AJAX, so both list the same vehicles
function readCatalogCriteria(query) {
    // Text typed in the search box (?search=golf). Anything that is not a single text is ignored
    const search = typeof query.search === 'string' ? query.search.trim() : '';
    // Category chosen with the buttons (?bodyType=suv). Unknown body types are ignored
    const bodyType = typeof query.bodyType === 'string' && Object.hasOwn(BODY_LABELS, query.bodyType) ? query.bodyType : '';
    // Sidebar filters
    const yearFrom = readNumber(query.yearFrom);
    const yearTo = readNumber(query.yearTo);
    const fuelType = readList(query.fuelType, Object.keys(FUEL_LABELS));
    const priceMin = readNumber(query.priceMin);
    const priceMax = readNumber(query.priceMax);
    const kilometers = readNumber(query.maxKilometers);
    const maxKilometers = KILOMETER_LIMITS.includes(kilometers) ? kilometers : null; // Only the limits of the list
    const site = readList(query.site, Object.keys(SITE_LABELS));
    return { search, bodyType, yearFrom, yearTo, fuelType, priceMin, priceMax, maxKilometers, site };
}

// Gets the vehicles of one page of the catalog (ready for the views) and whether there are more pages after it.
// A page after the last one has no vehicles
async function getCatalogPage(criteria, page) {
    const [total, vehicles] = await Promise.all([countVehicles(criteria), getVehicles(criteria, page)]);
    return { vehicles: vehicles.map(toVehicleView), hasMore: page * PAGE_SIZE < total };
}

// Main page: vehicle catalog, searchable by brand or model and filtered by category.
// It shows the first page; the next ones are added with the infinite scroll (public/js/catalog.js and GET /vehicles)
router.get('/', async (req, res) => {
    const criteria = readCatalogCriteria(req.query);
    const { search, bodyType, yearFrom, yearTo, fuelType, priceMin, priceMax, maxKilometers, site } = criteria;

    const { vehicles, hasMore } = await getCatalogPage(criteria, 1);

    // Search, category and filters as the start of a query string (e.g. "search=golf&"),
    // so the infinite scroll loads the next pages with the same choices
    const currentUrl = catalogUrl(criteria);
    const filterQuery = currentUrl === '/' ? '' : currentUrl.slice(2) + '&';

    // Category buttons: "Todos" plus one per body type. They keep the search and filters and mark the active category
    const categories = [{ label: 'Todos', url: catalogUrl({ ...criteria, bodyType: '' }), active: bodyType === '' }];
    for (const [value, label] of Object.entries(BODY_LABELS)) {
        categories.push({ label, url: catalogUrl({ ...criteria, bodyType: value }), active: value === bodyType });
    }

    // "Limpiar filtros" removes the sidebar filters but keeps the search and the category
    const clearFiltersUrl = catalogUrl({ search, bodyType });

    // Fuel type checkboxes, marking the ones that are checked
    const fuelOptions = Object.entries(FUEL_LABELS).map(([value, label]) => ({ value, label, checked: fuelType.includes(value) }));

    // Mileage options, marking the chosen one
    const kilometerOptions = KILOMETER_LIMITS.map(limit => ({
        value: limit,
        label: 'Hasta ' + limit.toLocaleString('es-ES') + ' km',
        selected: limit === maxKilometers
    }));

    // Source website checkboxes, marking the ones that are checked
    const siteOptions = Object.entries(SITE_LABELS).map(([value, label]) => ({ value, label, checked: site.includes(value) }));

    res.render('index', {
        pageTitle: 'Catálogo',
        navHome: true, // Marks "Inicio" as the current page in the navbar
        vehicles,
        search,
        bodyType,
        yearFrom,
        yearTo,
        fuelOptions,
        priceMin,
        priceMax,
        kilometerOptions,
        siteOptions,
        isFiltered: currentUrl !== '/',
        categories,
        clearFiltersUrl,
        filterQuery,
        hasMore // Whether the infinite scroll has more pages to load
    });
});

// Next page of the catalog for the infinite scroll (AJAX), with the same search, category and filters as the main page
// (e.g. "/vehicles?page=2&search=golf"). It answers { html, hasMore }: the cards of views/vehicle-cards.html and
// whether there are more pages to load
router.get('/vehicles', async (req, res) => {
    const criteria = readCatalogCriteria(req.query);
    const page = Math.max(Number.parseInt(req.query.page, 10) || 1, 1); // Missing or wrong values load the first page

    const { vehicles, hasMore } = await getCatalogPage(criteria, page);

    // The cards are rendered with the same partial view as the main page, so their HTML is not repeated
    res.render('vehicle-cards', { vehicles }, (error, html) => {
        if (error) {
            return sendJsonError(res, 500, 'No se han podido cargar más vehículos.');
        }
        res.json({ html, hasMore });
    });
});

// --- 3. Vehicles (main entity) ---

// New vehicle form (the same view is used to edit a vehicle)
// It must be declared before '/vehicle/:id' so that "new" is not taken as an id
router.get('/vehicle/new', (req, res) => {
    res.render('new-vehicle', {
        pageTitle: 'Añadir vehículo',
        navNewVehicle: true, // Marks "Añadir vehículo" as the current page in the navbar (only when creating)
        formAction: '/vehicle/new',
        cancelUrl: '/',
        fuelOptions: formOptions(FUEL_LABELS),
        bodyOptions: formOptions(BODY_LABELS)
    });
});

// Checks the data sent in the vehicle form and returns an object with the error message for each
// invalid field (empty if everything is right). It is shared by the routes that create and edit a
// vehicle: when editing, editedVehicleId stops the vehicle from being reported as a duplicate of itself
async function validateVehicleData(body, editedVehicleId = null) {
    const { brand, model, year, lowestPrice, fuelType, bodyType, description } = body;
    const errors = {};

    if (!brand || !brand.trim()) {
        errors.brand = 'La marca es obligatoria.';
    } else if (!/^[A-ZÁÉÍÓÚÑ]/.test(brand.trim())) {
        errors.brand = 'La marca debe comenzar con una letra mayúscula.';
    }

    if (!model || !model.trim()) {
        errors.model = 'El modelo es obligatorio.';
    } else if (!/^[A-ZÁÉÍÓÚÑ0-9]/.test(model.trim())) { // Some models are numbers (e.g. "Peugeot 3008")
        errors.model = 'El modelo debe comenzar con una letra mayúscula o un número.';
    }

    if (!fuelType || !Object.hasOwn(FUEL_LABELS, fuelType)) {
        errors.fuelType = 'El combustible seleccionado no es válido.';
    }

    if (!bodyType || !Object.hasOwn(BODY_LABELS, bodyType)) {
        errors.bodyType = 'La carrocería seleccionada no es válida.';
    }

    if (!description || description.trim().length < 10 || description.trim().length > 300) {
        errors.description = 'La descripción debe tener un mínimo de 10 caracteres y un máximo de 300.';
    }

    const numYear = Number(year);
    if (!year || !Number.isInteger(numYear) || numYear < 1900 || numYear > 2026) {
        errors.year = 'El año debe ser un número entero entre 1900 y 2026.';
    }

    const numPrice = Number(lowestPrice);
    if (!lowestPrice || isNaN(numPrice) || numPrice <= 0) {
        errors.lowestPrice = 'El precio debe ser un número mayor que 0.';
    }

    if (brand && model && !errors.brand && !errors.model) {
        const duplicateVehicle = await findDuplicateVehicles(brand.trim(), model.trim());
        if (duplicateVehicle && duplicateVehicle._id.toString() !== editedVehicleId) {
            errors.model = 'Ya existe este vehículo.';
        }
    }

    return errors;
}

// Processes the vehicle form, both to create a vehicle (/vehicle/new) and to edit one (/vehicle/:id/edit),
// validating the data, updating or deleting the image file on disk, and replying with JSON for AJAX requests
async function saveVehicleForm(req, res) {
    const vehicleId = req.params.id;
    const isAjax = req.get('X-Requested-With') === 'XMLHttpRequest';
    const formUrl = vehicleId ? `/vehicle/${vehicleId}/edit` : '/vehicle/new';

    const editedVehicle = vehicleId ? await getVehicle(vehicleId) : null;
    if (vehicleId && !editedVehicle) {
        if (isAjax) return sendJsonError(res, 404, 'El vehículo que intentas editar no existe.');
        return renderError(res, 404, 'El vehículo que intentas editar no existe.', '/', 'Volver al catálogo');
    }

    const fieldErrors = await validateVehicleData(req.body, vehicleId);
    if (req.imageRejected) {
        fieldErrors.image = IMAGE_FORMAT_ERROR;
    }

    if (Object.keys(fieldErrors).length > 0) {
        const msg = Object.values(fieldErrors).join(' ');
        if (isAjax) return sendJsonError(res, 400, msg, fieldErrors);
        return renderError(res, 400, msg, formUrl, 'Volver al formulario');
    }

    const { brand, model, year, lowestPrice, fuelType, bodyType, description } = req.body;
    const removeImage = req.body.removeImage === 'true';

    let imageFilename = editedVehicle ? (editedVehicle.imageFilename || null) : null;

    if (req.file) {
        // If replacing an existing image during edit, delete the old physical file
        if (editedVehicle?.imageFilename) {
            await fs.rm(path.join(UPLOADS_FOLDER, editedVehicle.imageFilename), { force: true });
        }
        imageFilename = req.file.filename;
    } else if (editedVehicle && removeImage && editedVehicle.imageFilename) {
        // If user clicked "Quitar imagen" during edit, delete the physical file
        await fs.rm(path.join(UPLOADS_FOLDER, editedVehicle.imageFilename), { force: true });
        imageFilename = null;
    }

    const vehicleData = {
        brand: brand.trim(),
        model: model.trim(),
        year: Number(year),
        lowestPrice: Number(lowestPrice),
        fuelType,
        bodyType,
        description: description.trim(),
        imageFilename
    };

    if (editedVehicle) {
        await updateVehicle(vehicleId, vehicleData);
        if (isAjax) {
            return res.json({ redirect: `/vehicle/${vehicleId}` });
        }
        return renderConfirmation(res, '¡Vehículo actualizado!',
            `Los cambios en el vehículo ${vehicleData.brand} ${vehicleData.model} se han guardado correctamente.`,
            [messageButton(`/vehicle/${vehicleId}`, 'Volver al detalle del vehículo')]);
    }

    const result = await addVehicle(vehicleData);
    const newId = result.insertedId.toString();

    if (isAjax) {
        return res.status(201).json({ redirect: `/vehicle/${newId}` });
    }

    renderConfirmation(res, '¡Vehículo añadido al catálogo!',
        `El vehículo ${vehicleData.brand} ${vehicleData.model} se ha guardado correctamente en el catálogo de IJAM Motors.`,
        [
            messageButton(`/vehicle/${newId}`, 'Ver detalle del vehículo', 'bi-eye'),
            messageButton('/', 'Volver al inicio', 'bi-arrow-left', false)
        ]);
}

// Create vehicle: multer reads the image and the fields of the form, and saveVehicleForm processes them
router.post('/vehicle/new', upload.single('image'), saveVehicleForm);

// Edit vehicle form: the same view as the new vehicle form, filled with the current data
router.get('/vehicle/:id/edit', async (req, res) => {
    const vehicle = await getVehicle(req.params.id);
    if (!vehicle) {
        return renderError(res, 404, 'El vehículo que intentas editar no existe.', '/', 'Volver al catálogo');
    }

    res.render('new-vehicle', {
        ...vehicle,
        pageTitle: 'Editar vehículo',
        editing: true,
        vehicleId: vehicle._id.toString(),
        hasOffers: (vehicle.offers || []).length > 0, // Its lowest price is calculated from the offers, so it cannot be typed
        formAction: `/vehicle/${vehicle._id}/edit`,
        cancelUrl: `/vehicle/${vehicle._id}`,
        fuelOptions: formOptions(FUEL_LABELS, vehicle.fuelType),
        bodyOptions: formOptions(BODY_LABELS, vehicle.bodyType)
    });
});

// Edit vehicle: processed by the same code as creating a vehicle
router.post('/vehicle/:id/edit', upload.single('image'), saveVehicleForm);

// Real-time AJAX duplicate check for vehicles, used by public/js/vehicle-form.js while the brand and model are typed.
// Answers { duplicate: true } or { duplicate: false }. When editing, excludeId stops the vehicle from being its own duplicate
router.get('/api/vehicles/check-duplicate', async (req, res) => {
    const brand = typeof req.query.brand === 'string' ? req.query.brand.trim() : '';
    const model = typeof req.query.model === 'string' ? req.query.model.trim() : '';
    const excludeId = typeof req.query.excludeId === 'string' ? req.query.excludeId : null;

    if (!brand || !model) {
        return res.json({ duplicate: false });
    }

    const existing = await findDuplicateVehicles(brand, model);
    const duplicate = Boolean(existing && existing._id.toString() !== excludeId);
    res.json({ duplicate });
});

// Vehicle detail page, with its offers and the form to add a new one
router.get('/vehicle/:id', async (req, res) => {
    const vehicle = await getVehicle(req.params.id);
    if (!vehicle) {
        return renderError(res, 404, 'El vehículo solicitado no existe o ha sido eliminado.', '/', 'Volver al catálogo');
    }

    res.render('vehicle', {
        pageTitle: `${vehicle.brand} ${vehicle.model}`,
        ...toVehicleView(vehicle),
        offers: (vehicle.offers || []).map(offer => toOfferView(offer, req.params.id)),
        hasOffers: (vehicle.offers || []).length > 0,
        siteOptions: formOptions(SITE_LABELS)
    });
});

// Delete main vehicle (AJAX: responds with JSON { redirect } or { error })
router.post('/vehicle/:id/delete', async (req, res) => {
    const vehicle = await getVehicle(req.params.id);
    if (!vehicle) {
        return sendJsonError(res, 404, 'No se pudo encontrar el vehículo que intentas borrar.');
    }

    await deleteVehicle(req.params.id);

    res.json({ redirect: '/' });
});

// --- 4. Offers (secondary entity, stored inside their vehicle) ---

// Finds an offer of a vehicle by its id (undefined if the vehicle does not have it)
function findOffer(vehicle, offerId) {
    return (vehicle?.offers || []).find(offer => offer._id.toString() === offerId);
}

// Adds to an offer the vehicle it belongs to and the formatted texts that the views display
function toOfferView(offer, vehicleId) {
    return {
        ...offer,
        vehicleId,
        // Always set, so that Mustache does not use the vehicle image when the offer has no image
        imageFilename: offer.imageFilename || null,
        siteLabel: SITE_LABELS[offer.site] || offer.site,
        priceText: Number(offer.price).toLocaleString('es-ES'),
        kmText: Number(offer.kilometers).toLocaleString('es-ES')
    };
}

// Answer of the routes that create and edit an offer: { html, lowestPriceText }, the card of the offer
// (views/offer-cards.html) to show it in the page and the lowest price of the vehicle, which may have changed
async function sendOfferCard(res, status, vehicleId, offerId) {
    const vehicle = await getVehicle(vehicleId);
    const offer = toOfferView(findOffer(vehicle, offerId), vehicleId);

    res.render('offer-cards', { offers: [offer] }, (error, html) => {
        if (error) {
            return sendJsonError(res, 500, 'La oferta se ha guardado, pero no se ha podido mostrar.');
        }
        res.status(status).json({ html, lowestPriceText: toVehicleView(vehicle).priceText });
    });
}

// Checks if a vehicle already has an offer with the same site, seller and price.
// When editing, editedOfferId stops the offer from being reported as a duplicate of itself
function isDuplicateOffer(offers, { site, seller, price }, editedOfferId = null) {
    const normalizedSeller = String(seller).trim().toLowerCase();
    return offers.some(offer =>
        offer._id.toString() !== editedOfferId &&
        offer.site === site &&
        offer.seller.trim().toLowerCase() === normalizedSeller &&
        offer.price === Number(price)
    );
}

// Checks the data sent in the offer form and returns the errors of each field ({ field: 'message' })
function validateOfferData(body, existingOffers = [], editedOfferId = null) {
    const { site, price, kilometers, seller, url, date } = body;
    const errors = {};

    if (!site || !Object.hasOwn(SITE_LABELS, site)) {
        errors.site = 'La página de origen seleccionada no es válida.';
    }

    const numPrice = Number(price);
    if (!price || isNaN(numPrice) || numPrice <= 0 || numPrice > 1000000) {
        errors.price = 'El precio debe ser un número válido entre 1 y 1.000.000 €.';
    }

    const numKm = Number(kilometers);
    if (!kilometers || isNaN(numKm) || numKm < 0 || numKm > 2000000) {
        errors.kilometers = 'El kilometraje debe ser un número válido entre 0 y 2.000.000 km.';
    }

    if (!seller || seller.trim().length < 2 || seller.trim().length > 80) {
        errors.seller = 'El nombre del vendedor debe tener entre 2 y 80 caracteres.';
    } else if (isDuplicateOffer(existingOffers, body, editedOfferId)) {
        errors.seller = 'Ya existe una oferta idéntica (mismo portal, vendedor y precio) para este vehículo.';
    }

    // Only web links are allowed: a "javascript:" link would run code when "Ver anuncio" is clicked
    if (!url || !/^https?:\/\/.+/.test(url.trim()) || !URL.canParse(url)) {
        errors.url = 'El enlace al anuncio original debe ser una URL válida que empiece por http:// o https://.';
    }

    if (!date || isNaN(Date.parse(date))) {
        errors.date = 'La fecha de publicación no es válida.';
    }

    return errors;
}

// Builds the offer fields to store from the data sent in the offer form (used to create and to edit an offer)
function buildOfferData(body, imageFilename) {
    const { site, price, kilometers, seller, url, date } = body;
    return {
        site,
        price: Number(price),
        kilometers: Number(kilometers),
        seller: seller.trim(),
        url: url.trim(),
        date,
        imageFilename
    };
}

// Real-time AJAX duplicate check for offers (same site, seller and price on the same vehicle), used by
// public/js/vehicle-detail.js before sending an offer form. Answers { duplicate: true } or { duplicate: false }
router.get('/vehicle/:id/offers/check-duplicate', async (req, res) => {
    const vehicle = await getVehicle(req.params.id);
    if (!vehicle) {
        return sendJsonError(res, 404, 'El vehículo solicitado no existe.');
    }

    const duplicate = isDuplicateOffer(vehicle.offers || [], req.query, req.query.excludeId);
    res.json({ duplicate });
});

// Create secondary entity (Offer) via AJAX. Answers the card of the new offer and the new lowest price (sendOfferCard)
router.post('/vehicle/:id/offers', upload.single('image'), async (req, res) => {
    const vehicle = await getVehicle(req.params.id);
    if (!vehicle) {
        return sendJsonError(res, 404, 'El vehículo al que intentas añadir la oferta no existe.');
    }

    const errors = validateOfferData(req.body, vehicle.offers || []);
    if (req.imageRejected) {
        errors.image = IMAGE_FORMAT_ERROR;
    }
    if (Object.keys(errors).length > 0) {
        return sendJsonError(res, 400, Object.values(errors).join(' '), errors);
    }

    const offerData = buildOfferData(req.body, req.file ? req.file.filename : null);
    const offerId = await addOfferToVehicle(req.params.id, offerData);

    await sendOfferCard(res, 201, req.params.id, offerId);
});

// Process in-place edit for a specific offer (AJAX). Answers the updated card and the lowest price (sendOfferCard)
router.post('/vehicle/:id/offers/:offerId/edit', upload.single('image'), async (req, res) => {
    const vehicle = await getVehicle(req.params.id);
    if (!vehicle) {
        return sendJsonError(res, 404, 'El vehículo solicitado no existe.');
    }

    const existingOffer = findOffer(vehicle, req.params.offerId);
    if (!existingOffer) {
        return sendJsonError(res, 404, 'La oferta que intentas modificar no existe.');
    }

    const errors = validateOfferData(req.body, vehicle.offers || [], req.params.offerId);
    if (req.imageRejected) {
        errors.image = IMAGE_FORMAT_ERROR;
    }
    if (Object.keys(errors).length > 0) {
        return sendJsonError(res, 400, Object.values(errors).join(' '), errors);
    }

    // Keep previous image if no new file is uploaded
    const updatedFields = buildOfferData(req.body, req.file ? req.file.filename : (existingOffer.imageFilename || null));
    await updateOfferInVehicle(req.params.id, req.params.offerId, updatedFields);

    await sendOfferCard(res, 200, req.params.id, req.params.offerId);
});

// Delete secondary entity (Offer) via AJAX. Answers { lowestPriceText }, the lowest price after deleting it
router.post('/vehicle/:id/offers/:offerId/delete', async (req, res) => {
    const vehicle = await getVehicle(req.params.id);
    if (!vehicle) {
        return sendJsonError(res, 404, 'El vehículo solicitado no existe.');
    }

    if (!findOffer(vehicle, req.params.offerId)) {
        return sendJsonError(res, 404, 'La oferta que intentas borrar no existe.');
    }

    await deleteOfferFromVehicle(req.params.id, req.params.offerId);

    // Reload vehicle to get the updated lowestPrice
    const updatedVehicle = await getVehicle(req.params.id);

    res.json({ lowestPriceText: toVehicleView(updatedVehicle).priceText });
});

// --- 5. Images saved in the uploads folder ---

// Sends an image from the uploads folder (used for vehicle and offer images)
function sendUploadedImage(res, imageFilename) {
    // The file name cannot contain folder separators, so only files inside uploads can be sent
    if (!imageFilename || /[\\/]/.test(imageFilename)) {
        return res.status(404).send('Image not found');
    }

    res.download(UPLOADS_FOLDER + '/' + imageFilename);
}

// Vehicle image, sent from the uploads folder
router.get('/vehicle/:id/image', async (req, res) => {
    const vehicle = await getVehicle(req.params.id);

    // Vehicles created without an image show a generic "no image" picture instead of a broken image
    if (vehicle && !vehicle.imageFilename) {
        return res.redirect('/assets/no-image.svg');
    }

    sendUploadedImage(res, vehicle?.imageFilename);
});

// Offer image, sent from the uploads folder like the vehicle image
router.get('/vehicle/:id/offers/:offerId/image', async (req, res) => {
    const vehicle = await getVehicle(req.params.id);
    const offer = findOffer(vehicle, req.params.offerId);

    sendUploadedImage(res, offer?.imageFilename);
});
