# גישה לרואה חשבון או לעוזר

הוספת רואה חשבון, עוזר או מייל נוסף שלכם ללדג'ר, בלדג'ר וב-Cloudflare Access, והסרה שלהם.

עודכן 2026-12-21

לכל אדם יש תפקיד בכל עסק.

- **Owner (בעלים):** הכול, כולל הגדרות, משתמשים, מספור וחיבור לרשות המסים.
- **Assistant (עוזר):** לקוחות, הצעות מחיר, דרישות תשלום, קבלות, שליחה, הוצאות ורישום ה[שעות](https://open-ledger.dev/help/time/) שלו. בלי הגדרות, משתמשים או רשות המסים.
- **Accountant (רואה חשבון):** רואה את מה שאתם מאשרים, עד תאריך סיום. כל פעולה נרשמת. רואה חשבון אף פעם לא מוציא או מבטל מסמך.

## הוספת אדם

שני מקומות, שניהם חובה.

### 1. בלדג'ר

1. בוחרים את העסק בבורר שלמעלה.
2. בתפריט הצד פותחים **Accountant > Users**.
3. לוחצים **Invite someone**.
4. מקלידים מייל ובוחרים תפקיד. לרואה חשבון צריך גם תאריך סיום ומתגים: מסמכי הכנסה, הוצאות, דוחות, החבילה החודשית, מבנה אחיד.
5. לוחצים **Send invite**.

למייל נוסף שלכם בוחרים **Owner**.

### 2. ב-Cloudflare Access

מיילים שהכנסתם בתוכנת ההתקנה כבר שם. לכל אחד חדש:

1. נכנסים ל-dash.cloudflare.com. בתפריט השמאלי, תחת **Protect & connect**, פותחים **Zero Trust**.
2. נכנסים ל-**Access controls > Applications** ומוצאים את **MTN Open Ledger** ברשימה.
3. בשורה שלו לוחצים על שם המדיניות בעמודה **Policies**. המדיניות נפתחת לעריכה.
4. תחת **Include > Emails** מוסיפים את המייל.
5. לוחצים **Save policy**.

עד שלב 5, Cloudflare עוצר את האדם בעמוד הכניסה שלו.

## הסרת אדם

לכל עסק נשאר תמיד בעלים אחד. לבעלים היחיד אין כפתור הסרה, והתפקיד שלו נעול. מוסיפים קודם בעלים נוסף.

1. בלדג'ר: **Accountant > Users**, לוחצים **Revoke** בשורה שלו.
2. ב-Cloudflare Access: פותחים את אותה מדיניות, מוחקים את המייל מ-**Include > Emails** ולוחצים **Save policy**.

## משרדי רואי חשבון: צוות המשרד

ב[מהדורת המשרד](https://open-ledger.dev/help/for-accounting-firms/), מנהלי הלדג'ר פותחים **הגדרות > צוות המשרד**. מי שנוסף שם ניגש לכל עסק לקוח, קיים ועתידי, כעוזר או כרואה חשבון. מנהל הוא בעלים בכל עסק ובהגדרות של כל הלדג'ר. כל אדם עדיין תופס מקום אחד ב-Cloudflare Access, ולכן מוסיפים גם את האימייל שלו למדיניות ה-Access.

בעלים של לקוח רואים את צוות המשרד ב**משתמשים** כ-**צוות המשרד**, בלי אימייל, ומשנים רק את הגישה לעסק שלהם.

## מה כל מתג מכסה

המתגים של רואה החשבון מכסים כל מסך, לא רק את התפריט:

- **Notes** (הערות) מכסה הערות על הוצאות.
- **Income documents** (מסמכי הכנסה) מכסה גם תלושי שכר.
- הצעות מחיר נשארות אצל הבעלים, בלי קשר למתגים.

## כמה בעלים

כשלעסקים באותו לדג'ר יש בעלים שונים, כל בעלים נשאר בתוך העסק שלו. מתגים ותאריכי סיום נקבעים לכל עסק בנפרד. הגדרות שחלות על כל הלדג'ר דורשות את מנהל הלדג'ר, הבעלים הראשון של העסק הראשון.

עדיין תקועים? [כתבו לנו מעמוד המחירים.](https://open-ledger.dev/pricing/#setup)

## עוד עזרה

- [לפני ההתקנה: מה צריך להכין](https://open-ledger.dev/help/before-you-start/)
- [התקנת Open Ledger IL צעד אחר צעד](https://open-ledger.dev/help/install/)
- [יצירת ה-API token ב-Cloudflare](https://open-ledger.dev/help/cloudflare-token/)
- [כניסה ראשונה והגדרות](https://open-ledger.dev/help/first-sign-in/)
- [חיבור לרשות המסים למספרי הקצאה](https://open-ledger.dev/help/tax-authority/)
- [מהצעת מחיר לקבלה: המסמכים הראשונים](https://open-ledger.dev/help/first-invoice/)
- [חתימה דיגיטלית: מה רשות המסים דורשת ואיך הלדג'ר עומד בכל כלל](https://open-ledger.dev/help/digital-signature/)
- [רישום שעות וחיוב לפי שעה](https://open-ledger.dev/help/time/)
- [גבייה עם גרואו, קארדקום או סולק אחר](https://open-ledger.dev/help/payment-providers/)
- [דוחות](https://open-ledger.dev/help/reports/)
- [הכנסת הוצאות ללדג'ר](https://open-ledger.dev/help/expenses/)
- [מה מוכר למס](https://open-ledger.dev/help/what-counts-for-tax/)
- [תלושי שכר](https://open-ledger.dev/help/salary-slips/)
- [שליחת מסמכים במייל, בלי ספאם](https://open-ledger.dev/help/email/)
- [חיבור Claude או אפליקציית AI אחרת (MCP)](https://open-ledger.dev/help/connect-claude/)
- [API לאפליקציות אחרות](https://open-ledger.dev/help/api/)
- [הוספה או החלפה של מפתח אחרי ההתקנה](https://open-ledger.dev/help/keys-later/)
- [עדכונים וגיבויים](https://open-ledger.dev/help/updates-backups/)
- [בעיות נפוצות ואיך פותרים אותן](https://open-ledger.dev/help/troubleshooting/)
- [הלדג'ר למשרדי רואי חשבון](https://open-ledger.dev/help/for-accounting-firms/)
- [עיצוב מסמכים](https://open-ledger.dev/help/document-design/)
- [מותגים כזהות מלאה](https://open-ledger.dev/help/brands/)
- [מעוסק לחברה בע"מ](https://open-ledger.dev/help/osek-to-company/)
- [איך מוצאים הגדרה](https://open-ledger.dev/help/settings/)

Source: https://open-ledger.dev/help/users/
