const dictionaries = {
  en: {
    nav_overview: 'Overview', nav_orders: 'Orders', nav_today: 'Today', nav_customers: 'Customers', nav_khata: 'Khata',
    nav_more: 'More', nav_products: 'Products', nav_settings: 'Settings', nav_memory: 'Memory',
    new_order: 'New Order', record_payment: 'Record Payment', sign_out: 'Sign out',
    search_placeholder: 'Search customers…', notifications: 'New messages',
    greeting_morning: 'Good morning, {name}.', greeting_afternoon: 'Good afternoon, {name}.', greeting_evening: 'Good evening, {name}.',
    dash_sub: "Here's what needs your attention today.",
    metric_deliver: 'Orders to Deliver', metric_collect: 'Money to Collect Today', metric_outstanding: 'Total Outstanding', metric_messages: 'New Customer Messages',
    todays_deliveries: "Today's Deliveries", todays_collections: 'Collections Due', view_all: 'View all', view_order: 'View order', mark_delivered: 'Mark delivered',
    process_message: 'Process message', order_now: 'Order now', no_deliveries: 'No deliveries due today.', no_collections: 'No collections due today.',
    inbox_title: 'Orders & Messages', inbox_sub: 'Customer messages waiting for you and every order in your shop.',
    incoming_messages: 'Incoming messages', all_orders: 'All orders', no_messages: 'No new messages.', no_orders: 'No orders yet.',
    repeat_title: 'Repeat-order draft', repeat_sub: 'Recall the previous order through Geniffy memory, apply the customer’s changes, then confirm.',
    memory_toggle: 'Memory', memory_on: 'Memory ON', memory_off: 'Memory OFF', memory_off_note: 'Memory is OFF — previous orders cannot be recalled.',
    customers_title: 'Customers', customers_sub: 'Everyone who buys from your shop, with their khata balance.',
    khata_title: 'Khata ledger', khata_sub: 'Outstanding balances computed from charges, payments and adjustments.',
    today_title: "Today's work", today_sub: 'Deliveries and collections that need you today.',
    new_order_title: 'New order', new_order_sub: 'Build a fresh order from your catalogue. It starts as a draft.',
    order_title: 'Order details', order_sub: 'Review, edit and confirm this order.',
    product_title: 'Products', product_sub: 'Your catalogue with prices used for every new order line.',
    settings_title: 'Settings', settings_sub: 'Shop profile, language, text size, demo controls and memory.',
    memory_title: 'Geniffy Memory', memory_sub: 'One memory space per shop, separated per customer by labels.',
    reminder_title: 'Payment reminder', reminder_sub: 'Draft a respectful reminder in the customer’s language. Nothing is sent automatically.',
    add_customer: 'Add customer', add_product: 'Add product', save: 'Save', save_changes: 'Save changes', cancel: 'Cancel', confirm: 'Confirm',
    back: 'Back', continue: 'Continue', loading: 'Loading…', error_generic: 'Something went wrong. Please try again.',
  },
  bn: {
    nav_overview: 'সারসংক্ষেপ', nav_orders: 'অর্ডার', nav_today: 'আজ', nav_customers: 'গ্রাহক', nav_khata: 'খাতা',
    nav_more: 'আরও', nav_products: 'পণ্য', nav_settings: 'সেটিংস', nav_memory: 'মেমরি',
    new_order: 'নতুন অর্ডার', record_payment: 'পেমেন্ট লিখুন', sign_out: 'সাইন আউট',
    search_placeholder: 'গ্রাহক খুঁজুন…', notifications: 'নতুন বার্তা',
    greeting_morning: 'শুভ সকাল, {name}।', greeting_afternoon: 'শুভ অপরাহ্ন, {name}।', greeting_evening: 'শুভ সন্ধ্যা, {name}।',
    dash_sub: 'আজ যা আপনার মনোযোগ দরকার।',
    metric_deliver: 'ডেলিভারি বাকি', metric_collect: 'আজ তোলার টাকা', metric_outstanding: 'মোট বাকি', metric_messages: 'নতুন গ্রাহকের বার্তা',
    todays_deliveries: 'আজকের ডেলিভারি', todays_collections: 'আদায় বাকি', view_all: 'সব দেখুন', view_order: 'অর্ডার দেখুন', mark_delivered: 'ডেলিভারি হয়েছে',
    process_message: 'বার্তা প্রক্রিয়া করুন', order_now: 'এখনই অর্ডার করুন', no_deliveries: 'আজ কোনো ডেলিভারি নেই।', no_collections: 'আজ কোনো আদায় নেই।',
    inbox_title: 'অর্ডার ও বার্তা', inbox_sub: 'গ্রাহকের নতুন বার্তা এবং দোকানের সব অর্ডার।',
    incoming_messages: 'আসা বার্তা', all_orders: 'সব অর্ডার', no_messages: 'নতুন বার্তা নেই।', no_orders: 'এখনও কোনো অর্ডার নেই।',
    repeat_title: 'পুনরাবৃত্ত অর্ডারের খসড়া', repeat_sub: 'জেনিফাই মেমরি থেকে আগের অর্ডার এনে পরিবর্তন যোগ করুন, তারপর নিশ্চিত করুন।',
    memory_toggle: 'মেমরি', memory_on: 'মেমরি চালু', memory_off: 'মেমরি বন্ধ', memory_off_note: 'মেমরি বন্ধ — আগের অর্ডার মনে করা যাবে না।',
    customers_title: 'গ্রাহক', customers_sub: 'আপনার দোকানের সব গ্রাহক ও তাদের খাতার বাকি।',
    khata_title: 'খাতা', khata_sub: 'চার্জ, পেমেন্ট ও সমন্বয় থেকে হিসাব করা মোট বাকি।',
    today_title: 'আজকের কাজ', today_sub: 'আজ যে ডেলিভারি ও আদায় দরকার।',
    new_order_title: 'নতুন অর্ডার', new_order_sub: 'পণ্যের তালিকা থেকে নতুন অর্ডার তৈরি করুন। এটি খসড়া হিসেবে শুরু হবে।',
    order_title: 'অর্ডারের বিবরণ', order_sub: 'অর্ডার দেখুন, সম্পাদনা করুন ও নিশ্চিত করুন।',
    product_title: 'পণ্য', product_sub: 'প্রতিটি নতুন অর্ডারে ব্যবহৃত দামসহ আপনার পণ্যের তালিকা।',
    settings_title: 'সেটিংস', settings_sub: 'দোকানের তথ্য, ভাষা, লেখার আকার, ডেমো ও মেমরি।',
    memory_title: 'জেনিফাই মেমরি', memory_sub: 'প্রতি দোকানের জন্য একটি মেমরি স্পেস, গ্রাহক অনুযায়ী লেবেল দিয়ে আলাদা।',
    reminder_title: 'পেমেন্ট রিমাইন্ডার', reminder_sub: 'গ্রাহকের ভাষায় ভদ্র রিমাইন্ডার তৈরি করুন। কিছুই স্বয়ংক্রিয়ভাবে পাঠানো হয় না।',
    add_customer: 'গ্রাহক যোগ করুন', add_product: 'পণ্য যোগ করুন', save: 'সংরক্ষণ', save_changes: 'পরিবর্তন সংরক্ষণ', cancel: 'বাতিল', confirm: 'নিশ্চিত করুন',
    back: 'পেছনে', continue: 'চালিয়ে যান', loading: 'লোড হচ্ছে…', error_generic: 'কিছু ভুল হয়েছে। আবার চেষ্টা করুন।',
  },
  hi: {
    nav_overview: 'अवलोकन', nav_orders: 'ऑर्डर', nav_today: 'आज', nav_customers: 'ग्राहक', nav_khata: 'खाता',
    nav_more: 'और', nav_products: 'उत्पाद', nav_settings: 'सेटिंग्स', nav_memory: 'मेमोरी',
    new_order: 'नया ऑर्डर', record_payment: 'भुगतान दर्ज करें', sign_out: 'साइन आउट',
    search_placeholder: 'ग्राहक खोजें…', notifications: 'नए संदेश',
    greeting_morning: 'सुप्रभात, {name}।', greeting_afternoon: 'नमस्ते, {name}।', greeting_evening: 'शुभ संध्या, {name}।',
    dash_sub: 'आज आपके ध्यान देने वाली बातें।',
    metric_deliver: 'डिलीवरी बाकी', metric_collect: 'आज वसूली', metric_outstanding: 'कुल बकाया', metric_messages: 'नए ग्राहक संदेश',
    todays_deliveries: 'आज की डिलीवरी', todays_collections: 'आज की वसूली', view_all: 'सभी देखें', view_order: 'ऑर्डर देखें', mark_delivered: 'डिलीवर हुआ',
    process_message: 'संदेश प्रोसेस करें', order_now: 'अभी ऑर्डर करें', no_deliveries: 'आज कोई डिलीवरी नहीं।', no_collections: 'आज कोई वसूली नहीं।',
    inbox_title: 'ऑर्डर और संदेश', inbox_sub: 'ग्राहकों के नए संदेश और दुकान के सभी ऑर्डर।',
    incoming_messages: 'आए संदेश', all_orders: 'सभी ऑर्डर', no_messages: 'कोई नया संदेश नहीं।', no_orders: 'अभी कोई ऑर्डर नहीं।',
    repeat_title: 'दोहराव ऑर्डर ड्राफ्ट', repeat_sub: 'जेनिफाई मेमोरी से पिछला ऑर्डर याद करें, बदलाव जोड़ें और फिर पुष्टि करें।',
    memory_toggle: 'मेमोरी', memory_on: 'मेमोरी चालू', memory_off: 'मेमोरी बंद', memory_off_note: 'मेमोरी बंद है — पिछला ऑर्डर याद नहीं किया जा सकता।',
    customers_title: 'ग्राहक', customers_sub: 'आपकी दुकान के सभी ग्राहक और उनका खाता बकाया।',
    khata_title: 'खाता', khata_sub: 'चार्ज, भुगतान और समायोजन से गणना किया गया बकाया।',
    today_title: 'आज का काम', today_sub: 'आज की ज़रूरी डिलीवरी और वसूली।',
    new_order_title: 'नया ऑर्डर', new_order_sub: 'अपने कैटलॉग से नया ऑर्डर बनाएँ। यह ड्राफ्ट के रूप में शुरू होगा।',
    order_title: 'ऑर्डर विवरण', order_sub: 'ऑर्डर देखें, बदलें और पुष्टि करें।',
    product_title: 'उत्पाद', product_sub: 'हर नए ऑर्डर में इस्तेमाल होने वाले दाम के साथ आपका कैटलॉग।',
    settings_title: 'सेटिंग्स', settings_sub: 'दुकान की जानकारी, भाषा, अक्षर आकार, डेमो और मेमोरी।',
    memory_title: 'जेनिफाई मेमोरी', memory_sub: 'प्रति दुकान एक मेमोरी स्पेस, हर ग्राहक लेबल से अलग।',
    reminder_title: 'भुगतान रिमाइंडर', reminder_sub: 'ग्राहक की भाषा में विनम्र रिमाइंडर बनाएँ। कुछ भी अपने आप नहीं भेजा जाता।',
    add_customer: 'ग्राहक जोड़ें', add_product: 'उत्पाद जोड़ें', save: 'सहेजें', save_changes: 'बदलाव सहेजें', cancel: 'रद्द करें', confirm: 'पुष्टि करें',
    back: 'पीछे', continue: 'जारी रखें', loading: 'लोड हो रहा है…', error_generic: 'कुछ गलत हुआ। फिर कोशिश करें।',
  },
};

export const LANGS = ['en', 'bn', 'hi'];
export function getLang() {
  const saved = localStorage.getItem('hisab_lang');
  return LANGS.includes(saved) ? saved : 'en';
}
export function setLang(lang) {
  if (LANGS.includes(lang)) localStorage.setItem('hisab_lang', lang);
}
export function t(key, vars = {}) {
  const dict = dictionaries[getLang()] || dictionaries.en;
  let text = dict[key] ?? dictionaries.en[key] ?? key;
  for (const [k, v] of Object.entries(vars)) text = text.replaceAll(`{${k}}`, String(v ?? ''));
  return text;
}
export function languageName(lang) {
  return { en: 'English', bn: 'বাংলা', hi: 'हिन्दी' }[lang] || 'English';
}
