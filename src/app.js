import express from 'express';
import mustacheExpress from 'mustache-express';
import bodyParser from 'body-parser';
import path from 'path';
import { fileURLToPath } from 'url';

import router from './router.js';
import './load_data.js';

const PORT = process.env.PORT || 3000; // Port of the web server, can be changed with the PORT environment variable

// Get the path of the current directory (src/)
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();

// Configure Mustache to render .html files
app.engine('html', mustacheExpress());
app.set('view engine', 'html');

// Without cache, because mustache-express does not find a view as a partial if it was rendered alone before,
// and the card views are used in both ways (e.g. vehicle-cards.html in the main page and in the infinite scroll)
app.disable('view cache');

// Go up one level ('..') to find the 'views' folder outside 'src'
app.set('views', path.join(__dirname, '..', 'views'));

// Serve static files from the 'public' folder at the root URL (e.g. /css/styles.css)
app.use(express.static(path.join(__dirname, '..', 'public')));

app.use(bodyParser.urlencoded({ extended: true }));

app.use('/', router);

app.listen(PORT, () => console.log(`Web ready in http://localhost:${PORT}/`));