/*
 * Vehicle form (views/new-vehicle.html), used to create and to edit a vehicle:
 * real-time validation of each field with the Bootstrap classes is-valid / is-invalid, AJAX duplicate check of the
 * brand and model, image chosen or dropped with its preview, and AJAX submit with a spinner.
 * Uses UI from public/js/ui.js (loaded in footer.html).
 */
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

    const submitBtn = document.getElementById('submitVehicleBtn');

    // Validation rules constants
    const ALLOWED_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'];
    const BRAND_REGEX = /^[A-ZÁÉÍÓÚÑ]/;
    const MODEL_REGEX = /^[A-ZÁÉÍÓÚÑ0-9]/; // Some models are numbers (e.g. "Peugeot 3008")
    const DUPLICATE_CHECK_DELAY = 300; // Milliseconds without typing before asking the server
    const excludeId = form.dataset.vehicleId || '';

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

    // Brand and model as one text, e.g. "Seat Ibiza"
    function getVehicleName() {
        return `${brandInput.value.trim()} ${modelInput.value.trim()}`;
    }

    // The model must start with a capital letter or a number, and the vehicle must not exist already
    function getModelError(model) {
        if (!MODEL_REGEX.test(model)) {
            return 'El modelo es obligatorio y debe comenzar por mayúscula o número.';
        }
        return getVehicleName() === duplicateName ? 'Ya existe un vehículo con esa marca y modelo.' : '';
    }

    // The year must be a whole number between 1900 and 2026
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
            const { duplicate } = await UI.fetchJSON(`/api/vehicles/check-duplicate?${params}`);
            if (duplicate) {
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

    // Shows an error under the image area ('' hides it)
    function setImageError(error) {
        imageError.textContent = error;
        imageError.classList.toggle('d-none', !error);
    }

    // Image chosen by the user, which is sent with the form
    let selectedImage = null;

    // Puts the chosen image in the file input, or leaves it empty. Its files can only be changed with a DataTransfer
    function updateFileInput() {
        const transfer = new DataTransfer();
        if (selectedImage) {
            transfer.items.add(selectedImage);
        }
        fileInput.files = transfer.files;
    }

    // Uses the file chosen or dropped by the user and shows its preview.
    // Files that are not images are discarded, so the form keeps the image it had
    function selectImage(file) {
        const isImage = ALLOWED_TYPES.includes(file.type);
        setImageError(isImage ? '' : 'No se ha añadido el archivo: la imagen debe estar en formato JPG, PNG, WEBP o GIF.');
        if (isImage) {
            selectedImage = file;
            removeImageInput.value = 'false'; // Reset deletion flag since a new image was chosen

            const reader = new FileReader();
            reader.onload = (e) => {
                previewImg.src = e.target.result;
                previewContainer.classList.remove('d-none');
            };
            reader.readAsDataURL(file);
        }
        updateFileInput();
    }

    // Open the hidden file input when clicking anywhere inside the drop zone
    dropZone.addEventListener('click', () => fileInput.click());

    // Handle file selection through the standard file picker
    fileInput.addEventListener('change', () => {
        if (fileInput.files[0]) selectImage(fileInput.files[0]);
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

    // Use the dropped file like the ones chosen with the file picker
    dropZone.addEventListener('drop', (e) => {
        const file = e.dataTransfer.files[0];
        if (file) selectImage(file);
    });

    // Clear the selected/current image and flag it for deletion on the server during edit
    removeImageBtn.addEventListener('click', () => {
        selectedImage = null;
        updateFileInput();
        previewImg.src = '';
        previewContainer.classList.add('d-none');
        removeImageInput.value = 'true';
        setImageError('');
    });

    // Shows under each field the errors found by the server ({ field: 'message' })
    function showServerErrors(errors = {}) {
        for (const [field, message] of Object.entries(errors)) {
            if (field === 'image') {
                setImageError(message);
            } else {
                setFieldError(form.elements[field], message);
            }
        }
    }

    // Submit the form via AJAX with loading spinner, redirecting on success or showing error modal
    form.addEventListener('submit', async (e) => {
        e.preventDefault();

        // The button is disabled from the beginning, so a double click does not send the form twice
        UI.showSpinner(submitBtn, 'Guardando...');
        try {
            if (!await validateForm()) return;

            const data = await UI.fetchJSON(form.action, {
                method: 'POST',
                headers: { 'X-Requested-With': 'XMLHttpRequest' },
                body: new FormData(form)
            });
            window.location.href = data.redirect; // Detail page of the vehicle
        } catch (error) {
            showServerErrors(error.errors);
            UI.handleError(error);
        } finally {
            UI.hideSpinner(submitBtn);
        }
    });
});
