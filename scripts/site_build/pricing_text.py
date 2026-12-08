"""Pricing page text: the three-option comparison, the installer steps and the pricing FAQ.

Shown when the shop is live. The ₪__P_INSTALLER__ column, steps and answers stay out before then.
"""

PRICING = {
    'en': dict(
        cmp_eyebrow='Compare', cmp_h='The three options side by side',
        cmp_p='The software is the same in all three. What changes is who installs it and how it reaches the Tax Authority.',
        cmp_cols=['', 'Free from source', '₪__P_INSTALLER__ installer', '₪__P_SETUP__ set up for you'],
        cmp_rows=[
            ('Price', 'Free', '₪__P_INSTALLER__ once (regular ₪__P_INSTALLER_WAS__)', '₪__P_SETUP__ once (regular ₪__P_SETUP_WAS__)'),
            ('Who installs it', 'You, with Node.js and Wrangler', 'You, with a Windows installer', 'We do, with you on a call'),
            ('Time to install', 'An afternoon', 'About 30 minutes', 'We handle it'),
            ('Allocation numbers', 'Your own ITA API app', 'Through Open Ledger’s approved app', 'Your own app, or through Open Ledger'),
            ('What you bring', 'A Cloudflare account, Node.js and a PDF signing key', 'A Windows computer, a Cloudflare account and the licence key', 'Your business details and your emails'),
            ('Where the data lives', 'Your Cloudflare account', 'Your Cloudflare account', 'Your Cloudflare account'),
            ('Updates', 'Free. You pull each release and deploy it yourself', 'Free. Run the installer again: it downloads the latest version and keeps your data', 'Free, with the same installer'),
            ('Subscription', 'None', 'None', 'None'),
        ],
        how_installer_h='With the ₪__P_INSTALLER__ installer',
        how_source_h='From source, free',
        steps_installer=[
            ('Buy and get the key', 'Pay ₪__P_INSTALLER__ and the licence key arrives by email. One key is one business, tied to its tax number.'),
            ('Run the Windows installer', 'Paste a Cloudflare API token. The installer creates the database, file storage and sign-in in your own account. No command line.'),
            ('Set up the business', 'Business profile, logo, signature and the starting number of each series, so numbering continues from your previous system.'),
        ],
        installer_note='About 30 minutes the first time, mostly creating accounts.',
        installer_link='See what you need before you install',
        need_p_shop='This list is for the free path from source. The installer needs less: a Windows computer, a Cloudflare account and the licence key.',
        faq_h='Pricing questions',
        faq=[
            ('Is there a monthly fee?', 'No. Each option is free or paid once. The Ledger runs on Cloudflare’s free plans. Workers Paid, from $5 a month, is optional and is paid to Cloudflare, not to us.'),
            ('What does the ₪__P_INSTALLER__ installer add to the free version?', 'Two things. A Windows installer that sets everything up in your Cloudflare account, and the Tax Authority connection through Open Ledger’s approved app, so you do not register an ITA API app of your own. The software is the same.'),
            ('Which option fits an עוסק פטור?', 'Any of them. A פטור business issues receipts, not tax invoices, so it does not need allocation numbers. The ₪__P_INSTALLER__ installer is the quickest way to start without technical work.'),
            ('Who holds my data?', 'You do. Every option creates the database and the files in your own Cloudflare account. Open Ledger does not hold your data.'),
            ('Is the software registered with the Tax Authority?', 'Yes. Open Ledger IL is registered as software for a computerized accounting system. You can check it in the Tax Authority registry.'),
            ('How do updates work, and do they cost anything?', 'Updates are free. With the installer, run it again: it finds your Ledger, downloads the latest version and keeps your data, keys and business details. The installer always installs the released code, unchanged. A copy with changed code is no longer the registered software.'),
        ],
    ),
    'he': dict(
        cmp_eyebrow='השוואה', cmp_h='שלוש האפשרויות זו לצד זו',
        cmp_p='התוכנה זהה בשלושתן. מה שמשתנה הוא מי מתקין אותה ואיך היא מתחברת לרשות המסים.',
        cmp_cols=['', 'חינם מקוד המקור', 'תוכנת התקנה ב-₪__P_INSTALLER__', 'הקמה עבורך ב-₪__P_SETUP__'],
        cmp_rows=[
            ('מחיר', 'חינם', '₪__P_INSTALLER__ חד פעמי (במקום ₪__P_INSTALLER_WAS__)', '₪__P_SETUP__ חד פעמי (במקום ₪__P_SETUP_WAS__)'),
            ('מי מתקין', 'אתה, עם Node.js ו-Wrangler', 'אתה, עם תוכנת התקנה לווינדוס', 'אנחנו, איתך בשיחה'),
            ('זמן התקנה', 'אחר צהריים', 'כ-30 דקות', 'אנחנו מטפלים בזה'),
            ('מספרי הקצאה', 'אפליקציית API משלך ברשות המסים', 'דרך האפליקציה המאושרת של Open Ledger', 'אפליקציה משלך, או דרך Open Ledger'),
            ('מה צריך להביא', 'חשבון Cloudflare, Node.js ומפתח חתימה ל-PDF', 'מחשב Windows, חשבון Cloudflare ומפתח הרישיון', 'פרטי העסק וכתובות המייל שלך'),
            ('איפה המידע', 'בחשבון Cloudflare שלך', 'בחשבון Cloudflare שלך', 'בחשבון Cloudflare שלך'),
            ('עדכונים', 'בחינם. מושכים כל גרסה ופורסים אותה בעצמך', 'בחינם. מריצים שוב את תוכנת ההתקנה: היא מורידה את הגרסה האחרונה ושומרת את המידע שלך', 'בחינם, עם אותה תוכנת התקנה'),
            ('מנוי', 'אין', 'אין', 'אין'),
        ],
        how_installer_h='עם תוכנת ההתקנה ב-₪__P_INSTALLER__',
        how_source_h='מקוד המקור, בחינם',
        steps_installer=[
            ('קונים ומקבלים מפתח', 'משלמים ₪__P_INSTALLER__ ומפתח הרישיון מגיע במייל. מפתח אחד לעסק אחד, לפי מספר העוסק.'),
            ('מריצים את תוכנת ההתקנה', 'מדביקים טוקן API של Cloudflare. תוכנת ההתקנה יוצרת בחשבון שלך את מסד הנתונים, אחסון הקבצים והכניסה. בלי שורת פקודה.'),
            ('הגדרת העסק', 'פרטי העסק, לוגו, חתימה ומספר ההתחלה של כל סדרה, כדי שהמספור ימשיך מהמערכת הקודמת.'),
        ],
        installer_note='כ-30 דקות בפעם הראשונה, רובן פתיחת חשבונות.',
        installer_link='מה צריך לפני ההתקנה',
        need_p_shop='הרשימה הזו היא למסלול החינמי מקוד המקור. תוכנת ההתקנה צריכה פחות: מחשב Windows, חשבון Cloudflare ומפתח הרישיון.',
        faq_h='שאלות על המחיר',
        faq=[
            ('יש תשלום חודשי?', 'לא. כל אפשרות היא בחינם או בתשלום אחד. המערכת רצה על התוכניות החינמיות של Cloudflare. Workers Paid, מ-$5 לחודש, הוא רשות ומשולם ל-Cloudflare, לא לנו.'),
            ('מה תוכנת ההתקנה ב-₪__P_INSTALLER__ מוסיפה על הגרסה החינמית?', 'שני דברים. תוכנת התקנה לווינדוס שמקימה הכול בחשבון Cloudflare שלך, וחיבור לרשות המסים דרך האפליקציה המאושרת של Open Ledger, כך שלא צריך לרשום אפליקציית API משלך. התוכנה עצמה זהה.'),
            ('איזו אפשרות מתאימה לעוסק פטור?', 'כל אחת מהן. עוסק פטור מוציא קבלות ולא חשבוניות מס, ולכן לא צריך מספרי הקצאה. תוכנת ההתקנה ב-₪__P_INSTALLER__ היא הדרך המהירה להתחיל בלי עבודה טכנית.'),
            ('מי מחזיק את המידע שלי?', 'אתה. בכל אפשרות מסד הנתונים והקבצים נוצרים בחשבון Cloudflare שלך. Open Ledger לא מחזיקה את המידע שלך.'),
            ('התוכנה רשומה ברשות המסים?', 'כן. Open Ledger IL רשומה כתוכנה לניהול מערכת חשבונות ממוחשבת. אפשר לבדוק את הרישום במאגר של רשות המסים.'),
            ('איך עובדים העדכונים, והם עולים כסף?', 'העדכונים בחינם. עם תוכנת ההתקנה, מריצים אותה שוב: היא מוצאת את הלדג\'ר שלך, מורידה את הגרסה האחרונה ושומרת את המידע, המפתחות ופרטי העסק. תוכנת ההתקנה מתקינה תמיד את הקוד שפורסם, בלי שינוי. עותק שהקוד שלו שונה כבר אינו התוכנה הרשומה.'),
        ],
    ),
}
