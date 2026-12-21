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

    // --- Create Offer (Client validation + AJAX duplicate check + DOM insert) ---
    const offerForm = document.getElementById('offerForm');
    const createOfferBtn = document.getElementById('createOfferBtn');
    const offersList = document.getElementById('offersList');
    const lowestPriceEl = document.getElementById('vehicleLowestPrice');
    const editOfferTemplate = document.getElementById('editOfferTemplate');

    const ALLOWED_IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'];

    // Shows the lowest price of the vehicle, which can change when its offers change
    function updateLowestPrice(priceText) {
        lowestPriceEl.textContent = `${priceText} €`;
    }

    function validateOfferForm(form) {
        let valid = true;
        const imageInput = form.querySelector('[name="image"]');
        const urlInput = form.querySelector('[name="url"]');
        const sellerInput = form.querySelector('[name="seller"]');

        if (sellerInput) {
            const len = sellerInput.value.trim().length;
            sellerInput.setCustomValidity(len >= 2 && len <= 80 ? '' : 'Invalid seller');
        }

        if (urlInput && urlInput.value) {
            try {
                const parsed = new URL(urlInput.value.trim());
                const ok = parsed.protocol === 'http:' || parsed.protocol === 'https:';
                urlInput.setCustomValidity(ok ? '' : 'Invalid URL');
            } catch {
                urlInput.setCustomValidity('Invalid URL');
            }
        } else if (urlInput) {
            urlInput.setCustomValidity('');
        }

        if (imageInput && imageInput.files.length > 0) {
            const ok = ALLOWED_IMAGE_TYPES.includes(imageInput.files[0].type);
            imageInput.setCustomValidity(ok ? '' : 'Invalid image');
        } else if (imageInput) {
            imageInput.setCustomValidity('');
        }

        if (!form.checkValidity()) {
            valid = false;
        }
        form.classList.add('was-validated');
        return valid;
    }

    async function checkDuplicateOffer(vehicleId, site, seller, price, excludeId = '') {
        const params = new URLSearchParams({ site, seller, price });
        if (excludeId) params.set('excludeId', excludeId);
        const data = await UI.fetchJSON(`/vehicle/${vehicleId}/offers/check-duplicate?${params.toString()}`);
        return Boolean(data && data.duplicate);
    }

    if (offerForm && createOfferBtn && offersList) {
        offerForm.addEventListener('submit', async (event) => {
            event.preventDefault();

            if (!validateOfferForm(offerForm)) {
                return;
            }

            const vehicleId = offerForm.dataset.vehicleId;
            const site = offerForm.site.value;
            const seller = offerForm.seller.value.trim();
            const price = offerForm.price.value;

            try {
                const isDuplicate = await checkDuplicateOffer(vehicleId, site, seller, price);
                if (isDuplicate) {
                    UI.showError('Ya existe una oferta idéntica (mismo portal, vendedor y precio) para este vehículo.');
                    return;
                }
            } catch (error) {
                UI.handleError(error);
                return;
            }

            const formData = new FormData(offerForm);
            const data = await UI.request(createOfferBtn, offerForm.action, {
                method: 'POST',
                body: formData,
                loadingText: 'Creando...'
            });

            if (!data) {
                return;
            }

            const noOffersAlert = document.getElementById('noOffersAlert');
            if (noOffersAlert) {
                noOffersAlert.remove();
            }

            offersList.insertAdjacentHTML('beforeend', data.html);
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

            const offerItem = form.closest('.offer-item');
            if (offerItem) {
                offerItem.remove();
            }

            updateLowestPrice(data.lowestPriceText);

            if (!data.hasOffers && !document.getElementById('noOffersAlert')) {
                offersList.insertAdjacentHTML('beforeend', `
                    <div id="noOffersAlert" class="col-12">
                        <div class="alert alert-light border text-center py-4">
                            Todavía no hay ofertas registradas para este vehículo. ¡Añade la primera abajo!
                        </div>
                    </div>
                `);
            }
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

            if (!validateOfferForm(form)) {
                return;
            }

            const offerItem = form.closest('.offer-item');
            const vehicleId = offerItem.dataset.vehicleId;
            const offerId = offerItem.dataset.offerId;
            const site = form.site.value;
            const seller = form.seller.value.trim();
            const price = form.price.value;

            try {
                const isDuplicate = await checkDuplicateOffer(vehicleId, site, seller, price, offerId);
                if (isDuplicate) {
                    UI.showError('Ya existe otra oferta idéntica (mismo portal, vendedor y precio) para este vehículo.');
                    return;
                }
            } catch (error) {
                UI.handleError(error);
                return;
            }

            const saveBtn = form.querySelector('.save-edit-offer-btn');
            const formData = new FormData(form);
            const data = await UI.request(saveBtn, form.action, {
                method: 'POST',
                body: formData,
                loadingText: 'Guardando...'
            });

            if (!data) {
                return;
            }

            offerItem.outerHTML = data.html;
            updateLowestPrice(data.lowestPriceText);
        });
    }


})();
