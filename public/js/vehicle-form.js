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
    const DUPLICATE_CHECK_DELAY = 300; // Milliseconds without typing before asking the server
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

    // Shows an error under a field with the Bootstrap validation classes. Without error, the field is marked as right
    function setFieldError(input, error) {
        input.classList.toggle('is-valid', !error);
        input.classList.toggle('is-invalid', Boolean(error));
        if (error) {
            input.parentElement.querySelector('.invalid-feedback').textContent = error;
        }
    }

    // Last vehicle (brand and model) that already exists according to the server
    let duplicateName = null;

    function getVehicleName() {
        return `${brandInput.value.trim()} ${modelInput.value.trim()}`;
    }

    function getModelError(model) {
        if (!MODEL_REGEX.test(model)) {
            return 'El modelo es obligatorio y debe comenzar por mayúscula o número.';
        }
        return getVehicleName() === duplicateName ? 'Ya existe un vehículo con esa marca y modelo.' : '';
    }

    function getYearError(value) {
        const year = Number(value);
        return Number.isInteger(year) && year >= 1900 && year <= 2026 ? '' : 'Introduce un año entero entre 1900 y 2026.';
    }

    // Validation rule of each field: gets its value and returns the error to show ('' if the value is right)
    const fieldRules = new Map([
        [brandInput, brand => BRAND_REGEX.test(brand) ? '' : 'La marca es obligatoria y debe comenzar por mayúscula.'],
        [modelInput, getModelError],
        [yearInput, getYearError],
        [priceInput, price => Number(price) > 0 ? '' : 'El precio debe ser un número mayor que 0.'],
        [fuelInput, fuelType => fuelType ? '' : 'Selecciona un tipo de combustible.'],
        [bodyInput, bodyType => bodyType ? '' : 'Selecciona un tipo de carrocería.'],
        [descInput, text => text.length >= 10 && text.length <= 300 ? '' : 'La descripción debe tener entre 10 y 300 caracteres.']
    ]);

    // Checks one field, shows its error under it and returns whether it is right
    function validateField(input) {
        const error = fieldRules.get(input)(input.value.trim());
        setFieldError(input, error);
        return !error;
    }

    // Asks the server (AJAX) if another vehicle has the same brand and model, and shows the error under the model
    async function checkDuplicate() {
        const brand = brandInput.value.trim();
        const model = modelInput.value.trim();
        if (!BRAND_REGEX.test(brand) || !MODEL_REGEX.test(model)) {
            return;
        }

        const vehicleName = getVehicleName();
        const params = new URLSearchParams({ brand, model });
        if (excludeId) params.append('excludeId', excludeId);

        try {
            const res = await fetch(`/api/vehicles/check-duplicate?${params}`);
            const data = await res.json();
            if (data.duplicate) {
                duplicateName = vehicleName;
                validateField(modelInput);
            }
        } catch {
            // The server checks it again when the form is sent, so the user can continue
        }
    }

    // Checks the whole form before sending it
    async function validateForm() {
        // Every field is checked, not only until the first wrong one, so all the errors are shown at once
        const results = [...fieldRules.keys()].map(validateField);
        if (results.includes(false)) {
            return false;
        }
        await checkDuplicate();
        return validateField(modelInput);
    }

    // Real-time validation: each field is checked when leaving it and, if it was wrong, while it is being corrected
    for (const input of fieldRules.keys()) {
        input.addEventListener('blur', (event) => {
            // Not when a button is clicked: the new error would move it before the click ends and the click would be lost
            if (!event.relatedTarget?.matches('.btn')) {
                validateField(input);
            }
        });
        input.addEventListener('input', () => {
            if (input.classList.contains('is-invalid')) {
                validateField(input);
            }
        });
    }

    // The brand and the model are also checked while typing. The server is asked when the user stops for a moment,
    // not on every key
    let duplicateTimer;
    for (const input of [brandInput, modelInput]) {
        input.addEventListener('input', () => {
            validateField(input);
            if (modelInput.value) {
                validateField(modelInput); // Changing the brand can also solve a duplicate
            }
            clearTimeout(duplicateTimer);
            duplicateTimer = setTimeout(checkDuplicate, DUPLICATE_CHECK_DELAY);
        });
    }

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
                            setFieldError(fieldMap[field], message);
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