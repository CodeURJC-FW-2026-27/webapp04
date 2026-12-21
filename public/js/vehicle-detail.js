/*
 * Dynamic interactions for the vehicle detail page (views/vehicle.html).
 * Uses window.UI helpers from public/js/ui.js (modals, spinners and JSON requests).
 */
(() => {
    'use strict';

    const deleteVehicleForm = document.getElementById('deleteVehicleForm');
    const deleteVehicleBtn = document.getElementById('deleteVehicleBtn');

    if (deleteVehicleForm && deleteVehicleBtn) {
        deleteVehicleForm.addEventListener('submit', async (event) => {
            event.preventDefault();

            const vehicleName = deleteVehicleForm.dataset.vehicleName || 'este vehículo';
            const confirmed = await UI.confirm({
                title: '¿Borrar vehículo?',
                message: `Se eliminará ${vehicleName} y todas sus ofertas. Esta acción no se puede deshacer.`,
                confirmText: 'Borrar',
                confirmClass: 'btn-danger',
                confirmIcon: 'bi-trash'
            });

            if (!confirmed) {
                return;
            }

            const data = await UI.request(deleteVehicleBtn, deleteVehicleForm.action, {
                method: 'POST',
                loadingText: 'Borrando...'
            });

            if (data && data.redirect) {
                window.location.href = data.redirect;
            }
        });
    }

    // --- Offer forms: create and edit (client validation + AJAX duplicate check + spinner) ---
    const offerForm = document.getElementById('offerForm');
    const offersList = document.getElementById('offersList');
    const lowestPriceEl = document.getElementById('vehicleLowestPrice');
    const editOfferTemplate = document.getElementById('editOfferTemplate');
    const noOffersAlert = document.getElementById('noOffersAlert');

    const ALLOWED_IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'];
    const IMAGE_ERROR = 'La imagen debe ser JPG, PNG, WEBP o GIF.';
    const DUPLICATE_ERROR = 'Ya existe una oferta idéntica (mismo portal, vendedor y precio) para este vehículo.';

    // Shows the lowest price of the vehicle, which can change when its offers change
    function updateLowestPrice(priceText) {
        lowestPriceEl.textContent = `${priceText} €`;
    }

    // Shows the notice only when the vehicle has no offers
    function updateNoOffersAlert() {
        const hasOffers = offersList.querySelector('.offer-item') !== null;
        noOffersAlert.classList.toggle('d-none', hasOffers);
    }

    // The rules of the offer fields are in their HTML attributes and the text of each error is under the field
    // (views/offer-fields.html). This function shows another error there, or goes back to those rules ('')
    function setFieldError(input, error) {
        const feedback = input.parentElement.querySelector('.invalid-feedback');
        feedback.dataset.defaultText ??= feedback.textContent;
        feedback.textContent = error || feedback.dataset.defaultText;
        input.setCustomValidity(error);
    }

    // Checks a field again, which also removes the error it had from the server.
    // The type of the image is the only rule that the HTML attributes cannot check
    function validateField(input) {
        const isWrongImage = input.type === 'file' && input.files.length > 0 && !ALLOWED_IMAGE_TYPES.includes(input.files[0].type);
        setFieldError(input, isWrongImage ? IMAGE_ERROR : '');
    }

    // Checks all the fields and shows their errors: with the was-validated class, Bootstrap shows in red every field
    // that is :invalid, which means that it breaks a rule of its HTML attributes (required, min, pattern...)
    // or has an error set with setCustomValidity. checkValidity returns false if any field is :invalid
    function validateOfferForm(form) {
        form.querySelectorAll('[name]').forEach(validateField);
        form.classList.add('was-validated');
        return form.checkValidity();
    }

    // Asks the server (AJAX) if the vehicle has another offer with the same site, seller and price
    async function isDuplicateOffer(form) {
        const { vehicleId, offerId = '' } = form.dataset;
        const params = new URLSearchParams({
            site: form.elements.site.value,
            seller: form.elements.seller.value,
            price: form.elements.price.value,
            excludeId: offerId
        });
        const { duplicate } = await UI.fetchJSON(`/vehicle/${vehicleId}/offers/check-duplicate?${params}`);
        return duplicate;
    }

    // Checks an offer form and sends it with AJAX. Creating and editing an offer use it, so both show the same errors.
    // Returns the answer of the server, or null if the offer has not been saved
    async function sendOfferForm(form, loadingText) {
        if (!validateOfferForm(form)) {
            return null;
        }

        // The button is disabled from the beginning, so a double click does not send the offer twice
        const submitBtn = form.querySelector('[type="submit"]');
        UI.showSpinner(submitBtn, loadingText);
        try {
            if (await isDuplicateOffer(form)) {
                setFieldError(form.elements.seller, DUPLICATE_ERROR);
                return null;
            }
            return await UI.fetchJSON(form.action, { method: 'POST', body: new FormData(form) });
        } catch (error) {
            // Errors of each field found by the server ({ field: 'message' })
            for (const [field, message] of Object.entries(error.errors ?? {})) {
                setFieldError(form.elements[field], message);
            }
            UI.handleError(error);
            return null;
        } finally {
            UI.hideSpinner(submitBtn);
        }
    }

    // While the user corrects a field, its error is updated
    function handleOfferInput(event) {
        const { form } = event.target;
        validateField(event.target);
        validateField(form.elements.seller); // Changing the site or the price can also solve a duplicate
    }

    // --- Create Offer (the new card is added to the list without reloading the page) ---
    if (offerForm && offersList) {
        offerForm.addEventListener('input', handleOfferInput);
        // Edit forms: they are created later, so the event is listened in the list that contains them (event delegation)
        offersList.addEventListener('input', handleOfferInput);

        offerForm.addEventListener('submit', async (event) => {
            event.preventDefault();

            const data = await sendOfferForm(offerForm, 'Creando...');
            if (!data) {
                return;
            }

            offersList.insertAdjacentHTML('beforeend', data.html);
            updateNoOffersAlert();
            updateLowestPrice(data.lowestPriceText);

            offerForm.reset();
            offerForm.classList.remove('was-validated');
        });
    }

    // --- Delete Offer dynamically (delegated so newly created cards work too) ---
    if (offersList) {
        offersList.addEventListener('submit', async (event) => {
            const form = event.target.closest('.delete-offer-form');
            if (!form) {
                return;
            }

            event.preventDefault();

            const confirmed = await UI.confirm({
                title: '¿Borrar oferta?',
                message: 'Esta oferta se eliminará de la comparativa del vehículo.',
                confirmText: 'Borrar',
                confirmClass: 'btn-danger',
                confirmIcon: 'bi-trash'
            });

            if (!confirmed) {
                return;
            }

            const submitBtn = form.querySelector('button[type="submit"]');
            const data = await UI.request(submitBtn, form.action, {
                method: 'POST',
                loadingText: ''
            });

            if (!data) {
                return;
            }

            form.closest('.offer-item').remove();
            updateNoOffersAlert();
            updateLowestPrice(data.lowestPriceText);
        });
    }

    // --- Edit Offer in-place (inline form instead of the card) ---
    const EDITABLE_FIELDS = ['site', 'price', 'kilometers', 'seller', 'url', 'date'];

    // Hides the card of an offer and shows in its place a copy of the edit form with the data of the offer,
    // which is in the data attributes of its element (views/offer-cards.html)
    function openEditForm(offerItem) {
        const { offerId, vehicleId } = offerItem.dataset;
        const editCard = editOfferTemplate.content.firstElementChild.cloneNode(true);
        const form = editCard.querySelector('.edit-offer-form');

        form.action = `/vehicle/${vehicleId}/offers/${offerId}/edit`;
        Object.assign(form.dataset, { vehicleId, offerId });
        for (const field of EDITABLE_FIELDS) {
            form.elements[field].value = offerItem.dataset[field];
        }
        // The fields are the same as in the create form, so they need other ids to not be repeated in the page
        for (const label of form.querySelectorAll('label')) {
            const input = form.elements[label.htmlFor];
            input.id = `${input.name}-${offerId}`;
            label.htmlFor = input.id;
        }

        offerItem.querySelector('.offer-card').classList.add('d-none');
        offerItem.append(editCard);
    }

    // Removes the edit form (the last element of the offer) and shows the card of the offer again
    function closeEditForm(offerItem) {
        offerItem.lastElementChild.remove();
        offerItem.querySelector('.offer-card').classList.remove('d-none');
    }

    if (offersList) {
        // Open inline edit form or cancel editing
        offersList.addEventListener('click', (event) => {
            const offerItem = event.target.closest('.offer-item');
            if (event.target.closest('.edit-offer-btn')) {
                openEditForm(offerItem);
            } else if (event.target.closest('.cancel-edit-offer-btn')) {
                closeEditForm(offerItem);
            }
        });

        // Submit inline edit form via AJAX
        offersList.addEventListener('submit', async (event) => {
            const form = event.target.closest('.edit-offer-form');
            if (!form) {
                return;
            }

            event.preventDefault();

            const offerItem = form.closest('.offer-item');
            const data = await sendOfferForm(form, 'Guardando...');
            if (!data) {
                return;
            }

            offerItem.outerHTML = data.html;
            updateLowestPrice(data.lowestPriceText);
        });
    }
})();
