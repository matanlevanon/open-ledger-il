# חיבור לרשות המסים למספרי הקצאה

מספרי הקצאה עם תוכנת ההתקנה או בהתקנה עצמית: מה כל דרך דורשת, איך מתחברים, וההתחברות מחדש כל 90 יום.

עודכן 2026-10-17

חשבונית מס לעוסק מורשה ישראלי מעל הסף צריכה מספר הקצאה מרשות המסים. עם חיבור, הלדג'ר מבקש את המספר כשמסיימים את החשבונית ומדפיס אותו על המסמך.

עוסק פטור לא מוציא חשבוניות מס, ולכן לא צריך חיבור. מתחברים כשעוברים לעוסק מורשה.

## שתי דרכים להתחבר

| | עם תוכנת ההתקנה | התקנה עצמית מקוד המקור |
| --- | --- | --- |
| אפליקציית API ברשות המסים | האפליקציה המאושרת של MTN. אין מה לבקש | אפליקציה משלכם. המדריך הזה לא עוסק בזה |
| Client id ו-secret | אין. תוכנת ההתקנה מגדירה את החיבור | שומרים אותם כסודות ב-Worker |
| פניות מישראל | תמיד, דרך הנתיב הישראלי של MTN | רשות המסים חוסמת פניות מחוץ לישראל. לפעמים תופסים את מרכז הנתונים של Cloudflare בתל אביב, או מפעילים ממסר משלכם על שרת בישראל |
| זמן הקמה | חלק מההתקנה של 3 דקות | שעות, ועוד זמן המתנה לאישור |
| עלות | כלול במחיר תוכנת ההתקנה | חינם, ועוד שרת אם מפעילים |

## עם תוכנת ההתקנה

1. בלדג'ר פותחים **ITA** בתפריט הצד.
2. לוחצים **Connect to ITA**.
3. נפתח עמוד הכניסה של רשות המסים. נכנסים עם המשתמש של העסק ברשות המסים: קוד המשתמש והקוד החד פעמי שמגיע לטלפון.
4. מאשרים את הבקשה. מסך ההסכמה מציג את האפליקציה של MTN. חוזרים ללדג'ר, והעמוד מציג **Connected** עם מספר הימים שנשארו.

## התקנה עצמית

הגשת בקשה לאפליקציית API משלכם ברשות המסים היא באחריותכם, והמדריך הזה לא מכסה אותה. כדי להתחבר מיד, [רוכשים את תוכנת ההתקנה](https://open-ledger.dev/help/install/) ומתחברים דרך ה-API המאושר של MTN.

בלי אפליקציה בכלל? הלדג'ר עובד גם במצב ידני: כל חשבונית שצריכה מספר מחכה בעמוד ITA, מבקשים את המספר באתר של רשות המסים ומקלידים אותו בחזרה.

## כל 90 יום

הכניסה לרשות המסים תקפה 90 יום בשתי הדרכים. עמוד ITA מציג **Login ends in N days**. עם התראות Slack, הלדג'ר מזהיר בימים 75, 85 ו-89. כשהיא נגמרת, פותחים **ITA** ולוחצים **Connect again**. חשבונית שעדיין מחכה למספר מופיעה ב-**Allocation queue** באותו עמוד. אחרי ההתחברות לוחצים **Retry now**.

## כשמספר נדחה

עמוד ITA מציג את הסיבה. האפשרויות הן לבטל את החשבונית, להמשיך בלי מספר עם הודעה על המסמך, או לעבור לחיוב עצמי (reverse charge) בהסכמת הלקוח. שאלו את רואה החשבון מה מתאים.

עדיין תקועים? [כתבו לנו מעמוד המחירים.](https://open-ledger.dev/pricing/#setup)

## עוד עזרה

- [לפני ההתקנה: מה צריך להכין](https://open-ledger.dev/help/before-you-start/)
- [התקנת Open Ledger IL צעד אחר צעד](https://open-ledger.dev/help/install/)
- [יצירת ה-API token ב-Cloudflare](https://open-ledger.dev/help/cloudflare-token/)
- [כניסה ראשונה והגדרות](https://open-ledger.dev/help/first-sign-in/)
- [גישה לרואה חשבון או לעוזר](https://open-ledger.dev/help/users/)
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

Source: https://open-ledger.dev/help/tax-authority/
