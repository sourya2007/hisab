import { PHRASES, PATTERNS } from './public/assets/js/i18n-phrases.js';

console.log('PHRASES keys:', Object.keys(PHRASES).length);
console.log('PATTERNS:', PATTERNS.length);
console.log('Sample Welcome:', JSON.stringify(PHRASES['Welcome to Hisab']));
console.log("Sample Today work:", JSON.stringify(PHRASES["Today's work"]));
console.log('Sample Sign in:', JSON.stringify(PHRASES['Sign in']));
