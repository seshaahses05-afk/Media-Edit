// Loading screen content: the app name and the © line (shared/brand.ts).
import { APP_NAME, COPYRIGHT, PRODUCT_BY } from '../shared/brand.js';

document.getElementById('name')!.textContent = APP_NAME;
document.getElementById('by')!.textContent = PRODUCT_BY;
document.getElementById('copy')!.textContent = COPYRIGHT;
