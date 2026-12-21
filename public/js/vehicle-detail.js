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

    const ALLOWED_IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'];

    function escapeHtml(value) {
        const div = document.createElement('div');
        div.textContent = value ?? '';
        return div.innerHTML;
    }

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

    // --- Edit Offer in-place (inline form inside the card) ---
    function renderEditOfferFormHtml(offer) {
        const siteOptions = [
            { value: 'cochesnet', label: 'Coches.net' },
            { value: 'wallapop', label: 'Wallapop' },
            { value: 'milanuncios', label: 'Milanuncios' },
            { value: 'autoscout24', label: 'AutoScout24' }
        ].map((opt) =>
            `<option value="${opt.value}"${opt.value === offer.site ? ' selected' : ''}>${opt.label}</option>`
        ).join('');

        return `
            <div class="card offer-card h-100 shadow-sm border border-primary">
                <div class="card-header bg-light border-0 pt-3 d-flex justify-content-between align-items-center">
                    <span class="fw-bold small text-primary"><i class="bi bi-pencil-square me-1"></i> Editando oferta</span>
                </div>
                <form class="card-body edit-offer-form" action="/vehicle/${escapeHtml(offer.vehicleId)}/offers/${escapeHtml(offer._id)}/edit" method="post" enctype="multipart/form-data" novalidate>
                    <div class="mb-2">
                        <label class="form-label form-label-sm mb-1">Portal</label>
                        <select class="form-select form-select-sm" name="site" required>
                            ${siteOptions}
                        </select>
                        <div class="invalid-feedback">Selecciona una página de origen.</div>
                    </div>
                    <div class="row g-2 mb-2">
                        <div class="col-6">
                            <label class="form-label form-label-sm mb-1">Precio (€)</label>
                            <input class="form-control form-control-sm" name="price" type="number" min="1" max="1000000" step="1" value="${escapeHtml(offer.price)}" required />
                            <div class="invalid-feedback">Entre 1 y 1.000.000 €.</div>
                        </div>
                        <div class="col-6">
                            <label class="form-label form-label-sm mb-1">Km</label>
                            <input class="form-control form-control-sm" name="kilometers" type="number" min="0" max="2000000" step="1" value="${escapeHtml(offer.kilometers)}" required />
                            <div class="invalid-feedback">Entre 0 y 2.000.000.</div>
                        </div>
                    </div>
                    <div class="mb-2">
                        <label class="form-label form-label-sm mb-1">Vendedor</label>
                        <input class="form-control form-control-sm" name="seller" type="text" minlength="2" maxlength="80" value="${escapeHtml(offer.seller)}" required />
                        <div class="invalid-feedback">Entre 2 y 80 caracteres.</div>
                    </div>
                    <div class="mb-2">
                        <label class="form-label form-label-sm mb-1">Enlace</label>
                        <input class="form-control form-control-sm" name="url" type="url" pattern="https?://.+" value="${escapeHtml(offer.url)}" required />
                        <div class="invalid-feedback">Debe empezar por http:// o https://.</div>
                    </div>
                    <div class="mb-2">
                        <label class="form-label form-label-sm mb-1">Fecha</label>
                        <input class="form-control form-control-sm" name="date" type="date" value="${escapeHtml(offer.date)}" required />
                        <div class="invalid-feedback">Selecciona una fecha válida.</div>
                    </div>
                    <div class="mb-3">
                        <label class="form-label form-label-sm mb-1">Nueva imagen (opcional)</label>
                        <input class="form-control form-control-sm" name="image" type="file" accept="image/jpeg,image/png,image/webp,image/gif" />
                        <div class="invalid-feedback">Solo JPG, PNG, WEBP o GIF.</div>
                    </div>
                    <div class="d-flex justify-content-end gap-2">
                        <button type="button" class="btn btn-sm btn-outline-secondary cancel-edit-offer-btn">Cancelar</button>
                        <button type="submit" class="btn btn-sm btn-primary save-edit-offer-btn">Guardar</button>
                    </div>
                </form>
            </div>
        `;
    }

    if (offersList) {
        // Open inline edit form or cancel editing
        offersList.addEventListener('click', (event) => {
            const editBtn = event.target.closest('.edit-offer-btn');
            if (editBtn) {
                const offerItem = editBtn.closest('.offer-item');
                if (!offerItem) return;

                // Store original card HTML so "Cancelar" restores it instantly
                offerItem.dataset.originalHtml = offerItem.innerHTML;

                const d = offerItem.dataset;
                offerItem.innerHTML = renderEditOfferFormHtml({
                    _id: d.offerId,
                    vehicleId: d.vehicleId,
                    site: d.site,
                    price: d.price,
                    kilometers: d.kilometers,
                    seller: d.seller,
                    url: d.url,
                    date: d.date
                });
                return;
            }

            const cancelBtn = event.target.closest('.cancel-edit-offer-btn');
            if (cancelBtn) {
                const offerItem = cancelBtn.closest('.offer-item');
                if (offerItem && offerItem.dataset.originalHtml) {
                    offerItem.innerHTML = offerItem.dataset.originalHtml;
                    delete offerItem.dataset.originalHtml;
                }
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
