document.addEventListener('DOMContentLoaded', () => {
    const form = document.getElementById('vehicleForm');
    if (!form) return;

    // Form field references
    const brandInput = document.getElementById('brand');
    const modelInput = document.getElementById('model');
    const yearInput = document.getElementById('year');
    const priceInput = document.getElementById('lowestPrice');
    const fuelInput = document.getElementById('fuelType');
    const bodyInput = document.getElementById('bodyType');
    const descInput = document.getElementById('description');

    // Image drag & drop and preview references
    const dropZone = document.getElementById('dropZone');
    const fileInput = document.getElementById('image');
    const removeImageInput = document.getElementById('removeImage');
    const previewContainer = document.getElementById('imagePreviewContainer');
    const previewImg = document.getElementById('imagePreview');
    const removeImageBtn = document.getElementById('removeImageBtn');
    const imageError = document.getElementById('imageError');

    // Submit button and loading spinner references
    const submitBtn = document.getElementById('submitVehicleBtn');
    const submitSpinner = document.getElementById('submitSpinner');
    const submitText = document.getElementById('submitText');

    // Validation rules constants
    const ALLOWED_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'];
    const BRAND_REGEX = /^[A-ZÁÉÍÓÚÑ]/;
    const MODEL_REGEX = /^[A-ZÁÉÍÓÚÑ0-9]/; // Some models are numbers (e.g. "Peugeot 3008")
    const excludeId = form.dataset.vehicleId || '';

    // Displays server or connection errors using the shared error modal from footer.html
    function showErrorDialog(message) {
        if (window.UI && typeof window.UI.showError === 'function') {
            window.UI.showError(message);
            return;
        }
        const modalEl = document.getElementById('errorModal');
        const msgEl = document.getElementById('errorModalMessage');
        if (modalEl && msgEl) {
            msgEl.textContent = message;
            bootstrap.Modal.getOrCreateInstance(modalEl).show();
        }
    }

    // Applies Bootstrap validation classes (is-valid / is-invalid) and updates the feedback text
    function setFieldState(input, isValid, message = '') {
        input.classList.toggle('is-valid', isValid);
        input.classList.toggle('is-invalid', !isValid);
        const feedback = input.parentElement.querySelector('.invalid-feedback');
        if (feedback && message) {
            feedback.textContent = message;
        }
    }

    // Checks against the server via AJAX whether a vehicle with the same brand and model already exists
    async function checkDuplicate() {
        const brand = brandInput.value.trim();
        const model = modelInput.value.trim();
        if (!BRAND_REGEX.test(brand) || !MODEL_REGEX.test(model)) {
            return false;
        }

        const params = new URLSearchParams({ brand, model });
        if (excludeId) params.append('excludeId', excludeId);

        try {
            const res = await fetch(`/api/vehicles/check-duplicate?${params}`);
            if (!res.ok) return false;
            const data = await res.json();
            if (data.duplicate) {
                setFieldState(modelInput, false, 'Ya existe un vehículo con esa marca y modelo.');
                return true;
            }
            return false;
        } catch {
            return false;
        }
    }

    // Runs all client-side validation rules and the real-time duplicate check before submitting
    async function validateForm() {
        let valid = true;

        const brand = brandInput.value.trim();
        if (!BRAND_REGEX.test(brand)) {
            setFieldState(brandInput, false, 'La marca es obligatoria y debe comenzar por mayúscula.');
            valid = false;
        } else {
            setFieldState(brandInput, true);
        }

        const model = modelInput.value.trim();
        if (!MODEL_REGEX.test(model)) {
            setFieldState(modelInput, false, 'El modelo es obligatorio y debe comenzar por mayúscula o número.');
            valid = false;
        } else {
            setFieldState(modelInput, true);
        }

        const year = Number(yearInput.value);
        if (!yearInput.value || !Number.isInteger(year) || year < 1900 || year > 2026) {
            setFieldState(yearInput, false, 'Introduce un año entero entre 1900 y 2026.');
            valid = false;
        } else {
            setFieldState(yearInput, true);
        }

        const price = Number(priceInput.value);
        if (!priceInput.value || isNaN(price) || price <= 0) {
            setFieldState(priceInput, false, 'El precio debe ser un número mayor que 0.');
            valid = false;
        } else {
            setFieldState(priceInput, true);
        }

        if (!fuelInput.value) {
            setFieldState(fuelInput, false, 'Selecciona un tipo de combustible.');
            valid = false;
        } else {
            setFieldState(fuelInput, true);
        }

        if (!bodyInput.value) {
            setFieldState(bodyInput, false, 'Selecciona un tipo de carrocería.');
            valid = false;
        } else {
            setFieldState(bodyInput, true);
        }

        const descLen = descInput.value.trim().length;
        if (descLen < 10 || descLen > 300) {
            setFieldState(descInput, false, 'La descripción debe tener entre 10 y 300 caracteres.');
            valid = false;
        } else {
            setFieldState(descInput, true);
        }

        if (valid && await checkDuplicate()) {
            valid = false;
        }

        return valid;
    }

    // Trigger real-time duplicate validation when leaving the brand or model fields
    brandInput.addEventListener('blur', checkDuplicate);
    modelInput.addEventListener('blur', checkDuplicate);

    // Validates the selected image format and renders a live preview using FileReader
    function handleFile(file) {
        if (!file || !ALLOWED_TYPES.includes(file.type)) {
            imageError.classList.remove('d-none');
            return;
        }
        imageError.classList.add('d-none');

        const reader = new FileReader();
        reader.onload = (e) => {
            previewImg.src = e.target.result;
            previewContainer.classList.remove('d-none');
            removeImageInput.value = 'false'; // Reset deletion flag since a new image was chosen
        };
        reader.readAsDataURL(file);
    }

    // Open the hidden file input when clicking anywhere inside the drop zone
    dropZone.addEventListener('click', () => fileInput.click());

    // Handle file selection through the standard file picker
    fileInput.addEventListener('change', () => {
        if (fileInput.files[0]) handleFile(fileInput.files[0]);
    });

    // Visual highlight while dragging a file over the drop zone
    ['dragenter', 'dragover'].forEach(eventName => {
        dropZone.addEventListener(eventName, (e) => {
            e.preventDefault();
            dropZone.classList.add('border-primary', 'bg-light');
        });
    });

    // Remove visual highlight when leaving the drop zone or dropping a file
    ['dragleave', 'drop'].forEach(eventName => {
        dropZone.addEventListener(eventName, (e) => {
            e.preventDefault();
            dropZone.classList.remove('border-primary', 'bg-light');
        });
    });

    // Assign the dropped file to the hidden input via DataTransfer and show its preview
    dropZone.addEventListener('drop', (e) => {
        const file = e.dataTransfer.files[0];
        if (file) {
            const dt = new DataTransfer();
            dt.items.add(file);
            fileInput.files = dt.files;
            handleFile(file);
        }
    });

    // Clear the selected/current image and flag it for deletion on the server during edit
    removeImageBtn.addEventListener('click', () => {
        fileInput.value = '';
        previewImg.src = '';
        previewContainer.classList.add('d-none');
        removeImageInput.value = 'true';
        imageError.classList.add('d-none');
    });

    // Submit the form via AJAX with loading spinner, redirecting on success or showing error modal
    form.addEventListener('submit', async (e) => {
        e.preventDefault();

        const isValid = await validateForm();
        if (!isValid) return;

        // Disable button and show loading spinner while the request is in flight
        submitBtn.disabled = true;
        submitSpinner.classList.remove('d-none');
        submitText.textContent = 'Guardando...';

        try {
            const formData = new FormData(form);
            const res = await fetch(form.action, {
                method: 'POST',
                headers: { 'X-Requested-With': 'XMLHttpRequest' },
                body: formData
            });

            const data = await res.json();

            if (!res.ok) {
                // Highlight individual fields returned by server-side validation
                if (data.errors) {
                    const fieldMap = {
                        brand: brandInput,
                        model: modelInput,
                        year: yearInput,
                        lowestPrice: priceInput,
                        fuelType: fuelInput,
                        bodyType: bodyInput,
                        description: descInput
                    };
                    for (const [field, message] of Object.entries(data.errors)) {
                        if (field === 'image') {
                            imageError.textContent = message;
                            imageError.classList.remove('d-none');
                        } else if (fieldMap[field]) {
                            setFieldState(fieldMap[field], false, message);
                        }
                    }
                }
                showErrorDialog(data.error || 'No se pudo guardar el vehículo.');
                return;
            }

            // Redirect to the vehicle detail page returned by the server
            window.location.href = data.redirect;
        } catch {
            showErrorDialog('Error de conexión con el servidor. Inténtalo de nuevo.');
        } finally {
            // Restore button state if there was an error
            submitBtn.disabled = false;
            submitSpinner.classList.add('d-none');
            submitText.textContent = 'Guardar';
        }
    });
});