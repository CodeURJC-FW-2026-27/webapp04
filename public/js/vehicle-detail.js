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

    function renderOfferCardHtml(offer) {
        const imageHtml = offer.imageFilename
            ? `<img src="/vehicle/${escapeHtml(offer.vehicleId)}/offers/${escapeHtml(offer._id)}/image" class="card-img-top" alt="Oferta en ${escapeHtml(offer.siteLabel)}" style="height: 180px; object-fit: cover;" />`
            : '';

        return `
            <div class="col-lg-4 col-md-6 mb-4 offer-item" data-offer-id="${escapeHtml(offer._id)}">
                <div class="card offer-card h-100 shadow-sm border-0">
                    ${imageHtml}
                    <div class="card-header bg-white border-0 pt-3">
                        <div class="d-flex justify-content-between align-items-center">
                            <span class="badge bg-secondary">${escapeHtml(offer.siteLabel)}</span>
                            <span class="h5 price mb-0 fw-bold">${escapeHtml(offer.priceText)} €</span>
                        </div>
                    </div>
                    <div class="card-body">
                        <ul class="list-unstyled mb-3">
                            <li class="mb-2"><i class="bi bi-speedometer2 text-muted me-2"></i><strong>${escapeHtml(offer.kmText)} km</strong></li>
                            <li class="mb-2"><i class="bi bi-building text-muted me-2"></i>${escapeHtml(offer.seller)}</li>
                            <li class="mb-0"><i class="bi bi-calendar-event text-muted me-2"></i>Publicado el ${escapeHtml(offer.date)}</li>
                        </ul>
                    </div>
                    <div class="card-footer bg-white border-0 pb-3 d-flex justify-content-between align-items-center">
                        <a href="${escapeHtml(offer.url)}" target="_blank" rel="noopener noreferrer" class="btn btn-sm btn-outline-primary">Ver anuncio</a>
                        <div class="d-flex gap-1">
                            <a href="/vehicle/${escapeHtml(offer.vehicleId)}/offers/${escapeHtml(offer._id)}/edit" class="btn btn-sm btn-outline-secondary" title="Editar oferta">
                                <i class="bi bi-pencil"></i>
                            </a>
                            <form action="/vehicle/${escapeHtml(offer.vehicleId)}/offers/${escapeHtml(offer._id)}/delete" method="post" class="m-0 delete-offer-form">
                                <button type="submit" class="btn btn-sm btn-outline-danger" title="Borrar oferta">
                                    <i class="bi bi-trash"></i>
                                </button>
                            </form>
                        </div>
                    </div>
                </div>
            </div>
        `;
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

            if (!data || !data.offer) {
                return;
            }

            const noOffersAlert = document.getElementById('noOffersAlert');
            if (noOffersAlert) {
                noOffersAlert.remove();
            }

            offersList.insertAdjacentHTML('beforeend', renderOfferCardHtml(data.offer));

            if (lowestPriceEl && data.lowestPriceText) {
                lowestPriceEl.textContent = `${data.lowestPriceText} €`;
            }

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

            if (lowestPriceEl && data.lowestPriceText) {
                lowestPriceEl.textContent = `${data.lowestPriceText} €`;
            }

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


})();
