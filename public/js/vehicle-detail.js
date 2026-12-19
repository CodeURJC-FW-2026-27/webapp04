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
})();
