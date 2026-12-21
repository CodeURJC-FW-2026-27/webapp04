/*
 * Infinite scroll of the main page (index.html): when the user gets close to the end of the vehicle grid,
 * the next page is requested with AJAX to GET /vehicles and its cards are added to the grid.
 * Uses UI.fetchJSON and UI.handleError from ui.js (loaded in footer.html).
 */
(() => {
    'use strict';

    // Distance (in pixels) between the end of the grid and the bottom of the screen at which the next page starts loading
    const LOAD_DISTANCE = 400;

    const grid = document.getElementById('vehicleGrid');
    const loadingIndicator = document.getElementById('loadingMore');

    // Search, category and filters of the page (e.g. "search=golf&"), so the next pages list the same vehicles
    const query = grid.dataset.query;
    let nextPage = 2; // The main page already shows the first page
    let hasMore = grid.dataset.hasMore === 'true';
    let loading = false;

    // Whether the end of the grid is less than LOAD_DISTANCE pixels below the bottom of the screen
    function isNearEnd() {
        return grid.getBoundingClientRect().bottom - window.innerHeight < LOAD_DISTANCE;
    }

    // Asks the server for the next page ({ html, hasMore }) and adds its cards at the end of the grid
    async function loadNextPage() {
        // Only one request at a time, and none when there are no more pages
        if (loading || !hasMore) {
            return;
        }
        loading = true;
        loadingIndicator.classList.remove('d-none');

        try {
            const data = await UI.fetchJSON(`/vehicles?${query}page=${nextPage}`);
            grid.insertAdjacentHTML('beforeend', data.html); // Adds the new cards after the ones already shown
            hasMore = data.hasMore;
            nextPage++;
        } catch (error) {
            // Stops loading, so the error is not shown again every time the user scrolls
            hasMore = false;
            UI.handleError(error);
        } finally {
            loading = false;
            loadingIndicator.classList.add('d-none');
        }

        // On big screens the new cards may still not reach the bottom of the screen, so there would be no scroll to continue
        if (isNearEnd()) {
            loadNextPage();
        }
    }

    // Called every time the user scrolls or the window changes its size
    function loadIfNearEnd() {
        if (isNearEnd()) {
            loadNextPage();
        }
    }

    window.addEventListener('scroll', loadIfNearEnd);
    window.addEventListener('resize', loadIfNearEnd);
    loadIfNearEnd(); // The first page may not fill the screen
})();
