/*
 * Client helpers shared by every page (loaded in footer.html after Bootstrap): window.UI
 * Modals (#errorModal, #confirmModal in footer.html), button spinners and JSON requests to the server.
 *
 * Server response contract for the routes called with UI.fetchJSON / UI.request:
 *   - Success: status 200/201 with JSON, e.g. { redirect: '/vehicle/123' } or the created/edited object.
 *   - Error: status 4xx/5xx with { error: 'Readable message in Spanish' } and, for validation errors,
 *     optionally { errors: { field: 'message' } }. In router.js, sendJsonError(res, status, message, errors) builds it.
 */
(() => {
    'use strict';

    const DEFAULT_ERROR_TITLE = 'Ha ocurrido un error';
    const NETWORK_ERROR = 'No se ha podido conectar con el servidor.';
    const INVALID_RESPONSE_ERROR = 'El servidor ha enviado una respuesta no válida.';
    const SERVER_ERROR = 'Error interno del servidor. Inténtalo de nuevo más tarde.';
    const REQUEST_ERROR = 'No se ha podido completar la operación.';

    // Messages used when the server answers an error without { error } in its JSON
    const STATUS_ERRORS = {
        400: 'Los datos enviados no son válidos.',
        403: 'No tienes permiso para realizar esta operación.',
        404: 'No se ha encontrado lo que buscabas.',
        409: 'La operación entra en conflicto con los datos existentes.',
        413: 'Los datos enviados son demasiado grandes.'
    };

    // Modal elements (footer.html is in every page and this script loads after it)
    const errorModalElement = document.getElementById('errorModal');
    const errorTitle = document.getElementById('errorModalTitle');
    const errorMessage = document.getElementById('errorModalMessage');

    const confirmModalElement = document.getElementById('confirmModal');
    const confirmIcon = document.getElementById('confirmModalIcon');
    const confirmTitle = document.getElementById('confirmModalTitle');
    const confirmMessage = document.getElementById('confirmModalMessage');
    const confirmButton = document.getElementById('confirmModalButton');

    // Promises waiting for the modals to close. The listeners below are added only once,
    // so opening a modal many times does not pile up listeners
    let errorWaiters = [];
    let confirmResolve = null;
    let confirmAccepted = false;

    errorModalElement.addEventListener('hidden.bs.modal', () => {
        const waiters = errorWaiters;
        errorWaiters = [];
        waiters.forEach((resolve) => resolve());
    });

    confirmButton.addEventListener('click', () => {
        confirmAccepted = true;
        bootstrap.Modal.getOrCreateInstance(confirmModalElement).hide();
    });

    // The answer is given once the modal is fully hidden, so that another modal (e.g. an error) can open right after
    confirmModalElement.addEventListener('hidden.bs.modal', () => {
        const resolve = confirmResolve;
        confirmResolve = null;
        if (resolve) {
            resolve(confirmAccepted);
        }
    });

    /**
     * Opens the error modal.
     * @param {string} message Text shown to the user.
     * @param {string} [title] Modal title.
     * @returns {Promise<void>} Resolves when the modal is closed (e.g. to redirect afterwards).
     */
    function showError(message, title = DEFAULT_ERROR_TITLE) {
        errorTitle.textContent = title;
        errorMessage.textContent = message || REQUEST_ERROR;

        return new Promise((resolve) => {
            errorWaiters.push(resolve);
            bootstrap.Modal.getOrCreateInstance(errorModalElement).show();
        });
    }

    /**
     * Opens the confirmation modal.
     * Usage: if (await UI.confirm({ title: '¿Borrar?', message: '...' })) { ... }
     * @param {object} options
     * @param {string} [options.title] Modal title.
     * @param {string} [options.message] Question shown to the user.
     * @param {string} [options.confirmText] Text of the confirm button.
     * @param {string} [options.confirmClass] Bootstrap class of the confirm button (also colors the icon).
     * @param {string} [options.confirmIcon] Bootstrap Icons class of the confirm button.
     * @returns {Promise<boolean>} true if the user confirms, false if they cancel or close the modal.
     */
    function confirm({ title = '¿Estás seguro?', message = '', confirmText = 'Borrar', confirmClass = 'btn-danger', confirmIcon: icon = 'bi-trash' } = {}) {
        // A previous question still open counts as cancelled
        if (confirmResolve) {
            confirmResolve(false);
        }
        confirmAccepted = false;

        confirmTitle.textContent = title;
        confirmMessage.textContent = message;
        confirmButton.className = `btn ${confirmClass} px-4`;
        confirmButton.querySelector('i').className = `bi ${icon} me-1`;
        confirmButton.querySelector('span').textContent = confirmText;
        // btn-danger -> text-danger, btn-outline-dark -> text-dark...
        confirmIcon.className = `mb-3 ${confirmClass.replace(/^btn-(outline-)?/, 'text-')}`;

        return new Promise((resolve) => {
            confirmResolve = resolve;
            bootstrap.Modal.getOrCreateInstance(confirmModalElement).show();
        });
    }

    // Original state of the buttons that are showing a spinner
    const spinnerButtons = new WeakMap();

    /**
     * Disables a button and shows a spinner with a text inside it.
     * @param {HTMLElement} button Button (or link styled as a button).
     * @param {string} [loadingText] Text shown next to the spinner.
     */
    function showSpinner(button, loadingText = 'Cargando...') {
        if (!button || spinnerButtons.has(button)) {
            return;
        }
        spinnerButtons.set(button, {
            html: button.innerHTML,
            disabled: button.disabled,
            hadDisabledClass: button.classList.contains('disabled')
        });

        const spinner = document.createElement('span');
        spinner.className = 'spinner-border spinner-border-sm me-1';
        spinner.setAttribute('aria-hidden', 'true');

        button.replaceChildren(spinner, document.createTextNode(` ${loadingText}`));
        button.disabled = true;
        button.classList.add('disabled'); // links (<a class="btn">) have no disabled property
        button.setAttribute('aria-busy', 'true');
    }

    /**
     * Restores a button changed by showSpinner.
     * @param {HTMLElement} button
     */
    function hideSpinner(button) {
        const original = button && spinnerButtons.get(button);
        if (!original) {
            return;
        }
        spinnerButtons.delete(button);

        button.innerHTML = original.html;
        button.disabled = original.disabled;
        button.classList.toggle('disabled', original.hadDisabledClass);
        button.removeAttribute('aria-busy');
    }

    // true for {...} and [...], false for FormData, URLSearchParams, Blob, strings...
    function isPlainData(body) {
        return Array.isArray(body) || Object.prototype.toString.call(body) === '[object Object]';
    }

    function createError(message, status, data) {
        const error = new Error(message);
        error.status = status;
        error.data = data;
        if (data && data.errors) {
            error.errors = data.errors;
        }
        return error;
    }

    /**
     * fetch wrapper for the JSON routes of the server.
     * The body can be FormData (sent as multipart, e.g. with images) or a plain object (sent as JSON).
     * Without method, it uses POST if there is a body and GET if not.
     * @param {string} url
     * @param {RequestInit} [options] Same options as fetch.
     * @returns {Promise<any>} The JSON of the response, or null if it has no body (e.g. 204).
     * @throws {Error} If the server answers an error: message is data.error (or a generic text for the status),
     *   with error.status, error.data and error.errors (validation errors by field, if sent).
     *   If the server cannot be reached: 'No se ha podido conectar con el servidor.' with error.status = 0.
     */
    async function fetchJSON(url, options = {}) {
        const { body, headers, method, ...otherOptions } = options;

        const requestHeaders = new Headers(headers);
        requestHeaders.set('Accept', 'application/json');

        let requestBody = body;
        if (isPlainData(body)) {
            requestHeaders.set('Content-Type', 'application/json');
            requestBody = JSON.stringify(body);
        }
        // With FormData no Content-Type is set: the browser adds it with the multipart boundary

        let response;
        let text;
        try {
            response = await fetch(url, {
                ...otherOptions,
                method: method || (body === undefined ? 'GET' : 'POST'),
                headers: requestHeaders,
                body: requestBody
            });
            text = await response.text();
        } catch (cause) {
            const error = createError(NETWORK_ERROR, 0, null);
            error.cause = cause;
            throw error;
        }

        // Read the JSON body. Empty bodies give null, other content (e.g. an HTML page) gives undefined
        let data = null;
        if (text) {
            const isJson = (response.headers.get('Content-Type') || '').includes('application/json');
            try {
                data = isJson ? JSON.parse(text) : undefined;
            } catch {
                data = undefined;
            }
        }

        if (!response.ok) {
            const fallback = STATUS_ERRORS[response.status] || (response.status >= 500 ? SERVER_ERROR : REQUEST_ERROR);
            throw createError((data && data.error) || fallback, response.status, data ?? null);
        }
        // A successful answer that is not JSON usually means the route still renders HTML or redirects
        if (data === undefined) {
            throw createError(INVALID_RESPONSE_ERROR, response.status, null);
        }
        return data;
    }

    /**
     * Shows an error caught in a catch to the user with the error modal.
     * @param {Error} error Usually thrown by fetchJSON.
     * @returns {Promise<void>} Resolves when the modal is closed.
     */
    function handleError(error) {
        console.error(error);
        return showError((error && error.message) || REQUEST_ERROR);
    }

    /**
     * Shortcut for the usual AJAX action of a button: spinner + fetchJSON + error modal.
     * The button is restored when the request ends, both on success and on error.
     * @param {HTMLElement} button Button that shows the spinner (can be null).
     * @param {string} url
     * @param {RequestInit & {loadingText?: string}} [options] fetch options, plus the text of the spinner.
     * @returns {Promise<any|null>} The JSON of the response if it went well. If it failed, the error modal
     *   is already open and it returns null (it never throws). By the contract, successful routes always
     *   send JSON, so null means that the request failed.
     */
    async function request(button, url, options = {}) {
        const { loadingText, ...fetchOptions } = options;

        showSpinner(button, loadingText);
        try {
            return await fetchJSON(url, fetchOptions);
        } catch (error) {
            handleError(error);
            return null;
        } finally {
            hideSpinner(button);
        }
    }

    window.UI = { showError, confirm, showSpinner, hideSpinner, fetchJSON, handleError, request };
})();
