# הוספה או החלפה של מפתח אחרי ההתקנה

הוספת מפתח Gemini, Anthropic, Resend, Slack או גוגל דרייב ללדג'ר דרך לוח הבקרה של Cloudflare, בלי להריץ שוב את ההתקנה.

עודכן 2026-10-17

הלדג'ר קורא את המפתחות שלו מה-Worker שלו ב-Cloudflare. Worker הוא התוכנה שמריצה את הלדג'ר. שם מוסיפים או מחליפים מפתח.

## איפה

1. נכנסים ל-dash.cloudflare.com.
2. בתפריט השמאלי, תחת **Build**, פותחים **Compute > Workers & Pages** ולוחצים **mtn-open-ledger**.
3. פותחים את הלשונית **Settings**. החלק הראשון הוא **Runtime variables and secrets**.
4. לוחצים **Add variable**. מקלידים את השם ב-**Key** ומדביקים את הערך ב-**Value**. למפתח מסמנים **Secret**. להגדרה רגילה משאירים לא מסומן.
5. לוחצים **Add variable and deploy**. הלדג'ר משתמש בערך החדש תוך דקה.

כדי לשנות ערך שכבר קיים, לוחצים על העיפרון בשורה שלו, מדביקים את הערך החדש ושומרים.

אחר כך Cloudflare מציג הודעה: "Update your Wrangler configuration with these changes to keep deployments in sync". היא מיועדת למי שמעלה מקוד המקור. סוגרים אותה ב-X. תוכנת ההתקנה שומרת על הערכים שלכם בעדכון.

השמות מדויקים, באותיות גדולות.

## אילו שמות

- **קריאת קבלות עם Gemini:** Secret בשם `GEMINI_API_KEY` עם המפתח, ומשתנה רגיל בשם `AI_PROVIDER` עם הערך `gemini`.
- **קריאת קבלות עם Anthropic:** Secret בשם `ANTHROPIC_API_KEY` עם המפתח, ומשתנה רגיל בשם `AI_PROVIDER` עם הערך `anthropic`. אם בהערה של הוצאה כתוב שהמפתח לא משויך ל-workspace, מוסיפים משתנה רגיל בשם `ANTHROPIC_WORKSPACE_ID` עם מזהה ה-workspace (`wrkspc_...`) מ-console.anthropic.com.
- **מודל קריאה אחר:** משתנה רגיל בשם `GEMINI_MODEL` או `ANTHROPIC_MODEL` עם שם המודל. שימושי כשהקריאה איטית או כשמודל יוצא משימוש.
- **שליחת מיילים:** Secret בשם `MAIL_API_KEY` עם מפתח Resend, ומשתנה רגיל בשם `MAIL_FROM` עם השולח, למשל `Acme Ltd <billing@acme.co.il>`.
- **התראות Slack:** Secret בשם `SLACK_WEBHOOK_URL`.
- **הוצאות מגוגל דרייב:** Secret בשם `GOOGLE_SERVICE_ACCOUNT_JSON` עם כל התוכן של קובץ ה-JSON, מה-`{` הראשון עד ה-`}` האחרון. לתיקייה משותפת בקישור, במקומו Secret בשם `GOOGLE_API_KEY` עם מפתח API של Google.
- **טוקן MCP:** Secret בשם `MCP_TOKEN`, ראו [חיבור Claude](https://open-ledger.dev/help/connect-claude/).

## כללים

- לא מדביקים מפתח במייל, בצ'אט או במסמך. רק ב-Cloudflare או בתוכנת ההתקנה.
- אם מפתח דלף, יוצרים חדש אצל הספק, מוחקים שם את הישן, ומחליפים כאן.

עדיין תקועים? [כתבו לנו מעמוד המחירים.](https://open-ledger.dev/pricing/#setup)

## עוד עזרה

- [לפני ההתקנה: מה צריך להכין](https://open-ledger.dev/help/before-you-start/)
- [התקנת Open Ledger IL צעד אחר צעד](https://open-ledger.dev/help/install/)
- [יצירת ה-API token ב-Cloudflare](https://open-ledger.dev/help/cloudflare-token/)
- [כניסה ראשונה והגדרות](https://open-ledger.dev/help/first-sign-in/)
- [גישה לרואה חשבון או לעוזר](https://open-ledger.dev/help/users/)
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
- [עדכונים וגיבויים](https://open-ledger.dev/help/updates-backups/)
- [בעיות נפוצות ואיך פותרים אותן](https://open-ledger.dev/help/troubleshooting/)
- [הלדג'ר למשרדי רואי חשבון](https://open-ledger.dev/help/for-accounting-firms/)
- [עיצוב מסמכים](https://open-ledger.dev/help/document-design/)
- [מותגים כזהות מלאה](https://open-ledger.dev/help/brands/)
- [מעוסק לחברה בע"מ](https://open-ledger.dev/help/osek-to-company/)
- [איך מוצאים הגדרה](https://open-ledger.dev/help/settings/)

Source: https://open-ledger.dev/help/keys-later/
