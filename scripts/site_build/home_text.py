"""
The home page, R62: eight sections around the ownership message. English and Hebrew.
Prices are never written here. The pricing section is OPTIONS_EN and OPTIONS_HE in text.py, which
read site.config.json through the __P_*__ placeholders.
"""

HOME = {
    'en': dict(
        badge='Registered with the Israel Tax Authority',
        h1='Your business accounting. Your infrastructure. Your data.', h1_promise='Your data.',
        lead='Invoices, receipts, expenses, contracts and reports for Israeli businesses. Source-available, and it runs on your own Cloudflare account.',
        setup='See setup options', demo='Try the live demo', guide='Read the deploy guide',
        price_installer='Install it yourself', price_setup='Set up for you', price_free='Free from source',
        price_line_label='Setup options and prices',
        demo_note='Demo with no install. Sample data, opens in seconds.',
        shot_alt='The Open Ledger dashboard: month figures, what needs attention, quick actions and open documents',
        shot_cap='Every screenshot on this page shows an invented demo business.',

        mob_eyebrow='On your phone', mob_h='The whole app on your phone',
        mob_p='Snap a receipt, issue a document and see what is open.',
        phones=[
            ('phone-quick.png', 'The Quick page with camera and gallery buttons and document shortcuts', 'Quick', 'Take a photo, pick from the gallery or start a document.'),
            ('phone-expense.png', 'Expense review with the fields Claude filled in', 'Review and file', 'Claude fills in the fields. You check them and file.'),
            ('phone-activity.png', 'Recent activity with documents and expenses', 'Recent activity', 'The latest documents and expenses, with amount and status.'),
            ('phone-dashboard.png', 'The dashboard on a phone with the month figures and quick actions', 'Dashboard', "This month's figures, what is due and quick actions."),
        ],

        own_eyebrow='Ownership', own_h='Your books belong to you.',
        own_p='Open Ledger is software you own, not a service you rent.',
        own=[
            ('database', 'Your database', 'Every document, client and expense sits in a D1 database in your Cloudflare account. Open it and you see every table.'),
            ('server', 'Your infrastructure', 'The app runs as a Worker on your own Cloudflare account. It starts on the Workers Free plan.'),
            ('archive', 'Your records', 'Download a backup at any time. Quarterly backups go to R2 and Google Drive.'),
        ],

        cap_eyebrow='What it does', cap_h='Everything a small Israeli business issues and files',
        cap_p='For a עוסק פטור today and a עוסק מורשה tomorrow.',
        caps=[
            ('file', 'Invoices and receipts', 'Quotes, payment requests, receipts and tax invoices, in English or in Hebrew and English.'),
            ('users', 'Clients', 'Each client with their documents, open balance and statement in one place.'),
            ('receipt', 'Expenses with AI', 'Forward a receipt by email, snap a photo, or import a month from Google Drive. Claude reads it.'),
            ('pen', 'Contracts and work orders', 'The client signs on any screen. A signed work order becomes a pro forma.'),
            ('chart', 'Reports', 'Profit and loss, client ledgers, the unified file and a login for your accountant.'),
            ('shield', 'Tax compliance and allocation numbers', 'Allocation numbers from the Israel Invoices API v2, with a retry queue. Rates carry the date they apply from.'),
        ],
        caps_more='See every feature',

        show_eyebrow='The product', show_h='See it before you install it',
        show_p='Real screens from the current version.',
        shots=[
            ('dashboard.png', 'The dashboard', 'Month figures, what needs attention and quick actions.'),
            ('document-new.png', 'Creating a document', 'Pick the client, add lines and payments, then issue it with the next number.'),
            ('clients.png', 'Clients', 'Every client, with contact details and open balances.'),
            ('expense-review.png', 'Expense review', 'Check what was read from the receipt, then file it.'),
            ('reports.png', 'Reports', 'The reports your accountant asks for, ready to export.'),
        ],

        ai_eyebrow='AI and automation', ai_h='Claude does the typing. You decide.',
        ai_p='You review what AI fills in. An expense waits in review until you file it.',
        ai=[
            ('Receipt reading', 'Claude reads the supplier, date, amount and VAT from a photo, a PDF or a forwarded email.'),
            ('Document reading', 'Past documents from another system are read and imported with the exchange rate printed on them.'),
            ('Expense categories', 'The category is filled in with the rest of the receipt. You check it before filing.'),
            ('MCP', 'Connect Claude through MCP and ask about clients, documents and expenses in plain language.'),
            ('API', 'Each app gets its own key. Nothing finalizes, sends or deletes through the API.'),
        ],

        comp_eyebrow='Compliance', comp_h='The rules the code enforces',
        comp_p='Facts about how the system works, not promises.',
        comp=[
            ('Sequential numbering', 'One gapless series per document type. A number is never reused.'),
            ('Issued documents never change', 'A final document is locked by database triggers and a hash chain. You fix it with a cancellation or a credit.'),
            ('Signed PDFs', 'Every issued document is a digitally signed PDF.'),
            ('Allocation numbers', 'When the Tax Authority requires a מספר הקצאה, the tax invoice PDF waits for it.'),
            ('Historical VAT and exchange rates', 'VAT, thresholds and Bank of Israel exchange rates are stored with the date they apply from.'),
            ('Backups and the audit log', 'Quarterly backups to R2 and Google Drive. Every accountant action is written to the audit log.'),
        ],

        price_note='One payment, no subscription. The code is free for your own business.',

        final_h='Take control of your business accounting.',
        final_p='Open the demo now, or pick how you want to start.',
        final_demo='Try the demo', final_start='See pricing and setup', mid_setup='See pricing and setup',
    ),
    'he': dict(
        badge='רשומה ברשות המסים',
        h1='ניהול החשבונות של העסק שלך. התשתית שלך. המידע שלך.', h1_promise='המידע שלך.',
        lead='חשבוניות, קבלות, הוצאות, חוזים ודוחות לעסקים בישראל. קוד מקור גלוי, והמערכת רצה בחשבון Cloudflare שלך.',
        setup='לאפשרויות ההתקנה', demo='נסו את ההדגמה', guide='למדריך ההתקנה',
        price_installer='התקנה עצמית', price_setup='הקמה עבורך', price_free='חינם מקוד המקור',
        price_line_label='אפשרויות ההתקנה והמחירים',
        demo_note='הדגמה בלי התקנה. נתוני דוגמה, נפתח תוך שניות.',
        shot_alt='לוח הבקרה של Open Ledger: נתוני החודש, מה דורש טיפול, פעולות מהירות ומסמכים פתוחים',
        shot_cap='כל צילומי המסך בעמוד הזה מציגים עסק דוגמה בדוי.',

        mob_eyebrow='בטלפון', mob_h='כל האפליקציה בטלפון',
        mob_p='מצלמים קבלה, מפיקים מסמך ורואים מה פתוח.',
        phones=[
            ('phone-quick.png', 'המסך המהיר עם כפתורי מצלמה וגלריה וקיצורי מסמכים', 'מהיר', 'מצלמים, בוחרים מהגלריה או פותחים מסמך חדש.'),
            ('phone-expense.png', 'בדיקת הוצאה עם השדות ש-Claude מילא', 'בדיקה ותיוק', 'Claude ממלא את השדות. אתם בודקים ומתייקים.'),
            ('phone-activity.png', 'פעילות אחרונה עם מסמכים והוצאות', 'פעילות אחרונה', 'המסמכים וההוצאות האחרונים, עם סכום וסטטוס.'),
            ('phone-dashboard.png', 'לוח הבקרה בטלפון עם נתוני החודש ופעולות מהירות', 'לוח בקרה', 'נתוני החודש, מה לתשלום ופעולות מהירות.'),
        ],

        own_eyebrow='בעלות', own_h='הספרים שלך שייכים לך.',
        own_p='Open Ledger היא תוכנה שבבעלותך, לא שירות בשכירות.',
        own=[
            ('database', 'מסד הנתונים שלך', 'כל מסמך, לקוח והוצאה נשמרים במסד D1 בחשבון Cloudflare שלך. פותחים אותו ורואים כל טבלה.'),
            ('server', 'התשתית שלך', 'המערכת רצה כ-Worker בחשבון Cloudflare שלך. אפשר להתחיל בתוכנית Workers החינמית.'),
            ('archive', 'הרשומות שלך', 'אפשר להוריד גיבוי בכל רגע. גיבוי רבעוני נשמר ב-R2 וב-Google Drive.'),
        ],

        cap_eyebrow='מה היא עושה', cap_h='כל מה שעסק קטן בישראל מפיק ומגיש',
        cap_p='לעוסק פטור היום, ולעוסק מורשה מחר.',
        caps=[
            ('file', 'חשבוניות וקבלות', 'הצעות מחיר, דרישות תשלום, קבלות וחשבוניות מס, באנגלית או בעברית ובאנגלית.'),
            ('users', 'לקוחות', 'כל לקוח עם המסמכים שלו, היתרה הפתוחה וכרטסת, במקום אחד.'),
            ('receipt', 'הוצאות עם AI', 'מעבירים קבלה במייל, מצלמים, או מייבאים חודש שלם מ-Google Drive. Claude קורא אותה.'),
            ('pen', 'חוזים והזמנות עבודה', 'הלקוח חותם בכל מסך. הזמנת עבודה חתומה הופכת לחשבון עסקה.'),
            ('chart', 'דוחות', 'רווח והפסד, כרטסות לקוחות, מבנה אחיד וכניסה לרואה החשבון.'),
            ('shield', 'עמידה בדרישות ומספרי הקצאה', 'מספרי הקצאה מ-API החשבוניות של רשות המסים, עם תור ניסיונות חוזרים. כל שיעור נשמר עם התאריך שממנו הוא חל.'),
        ],
        caps_more='לכל היכולות',

        show_eyebrow='המוצר', show_h='רואים לפני שמתקינים',
        show_p='מסכים אמיתיים מהגרסה הנוכחית.',
        shots=[
            ('dashboard.png', 'לוח הבקרה', 'נתוני החודש, מה דורש טיפול ופעולות מהירות.'),
            ('document-new.png', 'יצירת מסמך', 'בוחרים לקוח, מוסיפים שורות ותשלומים, ומפיקים עם המספר הבא.'),
            ('clients.png', 'לקוחות', 'כל הלקוחות, עם פרטי קשר ויתרות פתוחות.'),
            ('expense-review.png', 'בדיקת הוצאה', 'בודקים מה נקרא מהקבלה, ומתייקים.'),
            ('reports.png', 'דוחות', 'הדוחות שרואה החשבון מבקש, מוכנים לייצוא.'),
        ],

        ai_eyebrow='AI ואוטומציה', ai_h='Claude מקליד. את ההחלטה מקבלים אתם.',
        ai_p='אתם בודקים כל מה שה-AI ממלא. הוצאה ממתינה לבדיקה עד שמתייקים אותה.',
        ai=[
            ('קריאת קבלות', 'Claude קורא ספק, תאריך, סכום ומע"מ מתמונה, מ-PDF או ממייל שהועבר.'),
            ('קריאת מסמכים', 'מסמכי עבר ממערכת אחרת נקראים ומיובאים עם שער החליפין שמודפס עליהם.'),
            ('קטגוריות הוצאה', 'הקטגוריה מתמלאת יחד עם שאר הקבלה. בודקים אותה לפני התיוק.'),
            ('MCP', 'מחברים את Claude דרך MCP ושואלים על לקוחות, מסמכים והוצאות בשפה פשוטה.'),
            ('API', 'כל אפליקציה מקבלת מפתח משלה. דרך ה-API שום מסמך לא מופק, נשלח או נמחק.'),
        ],

        comp_eyebrow='עמידה בדרישות', comp_h='הכללים שהקוד אוכף',
        comp_p='עובדות על אופן פעולת המערכת, לא הבטחות.',
        comp=[
            ('מספור רציף', 'סדרה אחת בלי פערים לכל סוג מסמך. מספר אף פעם לא חוזר.'),
            ('מסמך שהופק לא משתנה', 'מסמך סופי נעול בטריגרים של מסד הנתונים ובשרשרת גיבוב. מתקנים בביטול או בזיכוי.'),
            ('PDF חתום', 'כל מסמך שהופק הוא PDF בחתימה דיגיטלית.'),
            ('מספרי הקצאה', 'כשרשות המסים דורשת מספר הקצאה, ה-PDF של חשבונית המס ממתין לו.'),
            ('מע"מ ושערי חליפין היסטוריים', 'מע"מ, תקרות ושערי בנק ישראל נשמרים עם התאריך שממנו הם חלים.'),
            ('גיבויים ויומן ביקורת', 'גיבוי רבעוני ל-R2 ול-Google Drive. כל פעולה של רואה החשבון נרשמת ביומן הביקורת.'),
        ],

        price_note='תשלום אחד, בלי מנוי. הקוד חינם לעסק שלך.',

        final_h='קחו שליטה על ניהול החשבונות של העסק.',
        final_p='פתחו את ההדגמה עכשיו, או בחרו איך להתחיל.',
        final_demo='נסו את ההדגמה', final_start='למחירים ולאפשרויות ההתקנה', mid_setup='למחירים ולאפשרויות ההתקנה',
    ),
}

# Lucide-style outline icons, 24px grid, drawn with the stroke the app uses (1.75).
ICONS = {
    'database': '<ellipse cx="12" cy="5.5" rx="7.5" ry="2.5"/><path d="M4.5 5.5v13c0 1.4 3.4 2.5 7.5 2.5s7.5-1.1 7.5-2.5v-13"/><path d="M4.5 12c0 1.4 3.4 2.5 7.5 2.5s7.5-1.1 7.5-2.5"/>',
    'server': '<rect x="3" y="4" width="18" height="7" rx="2"/><rect x="3" y="13" width="18" height="7" rx="2"/><path d="M7 7.5h.01M7 16.5h.01"/>',
    'archive': '<rect x="3" y="4" width="18" height="5" rx="1.5"/><path d="M5 9v9a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V9"/><path d="M10 13h4"/>',
    'file': '<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5"/><path d="M9 13h6M9 17h6"/>',
    'users': '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0 1 13 0"/><path d="M16 4.6a3.5 3.5 0 0 1 0 6.8M18 14.5a6.5 6.5 0 0 1 3.5 5.5"/>',
    'receipt': '<path d="M6 3h12v18l-3-2-3 2-3-2-3 2z"/><path d="M9 8h6M9 12h6"/>',
    'pen': '<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5"/><path d="M8.5 17.5c1.5-2 2.5-2 3 0s1.5 1 3-1"/>',
    'chart': '<path d="M4 4v16h16"/><path d="M8 16v-4M12 16V8M16 16v-6"/>',
    'shield': '<path d="M12 3l8 3v6c0 4.5-3.4 8-8 9-4.6-1-8-4.5-8-9V6z"/><path d="M8.5 12l2.5 2.5 4.5-5"/>',
}


def icon(name):
    return ('<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" '
            'stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + ICONS[name] + '</svg>')
