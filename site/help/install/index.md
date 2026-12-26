# התקנת Open Ledger IL צעד אחר צעד

כל מסך בתוכנת ההתקנה ל-Windows, ממפתח הרישיון ועד כתובת הלדג'ר, עם מה למלא ומה אפשר לדלג.

עודכן 2026-11-12

## תוכנת ההתקנה מגיעה עם הרכישה

קונים את תוכנת ההתקנה המחוברת ב-₪99, מחיר השקה (מחיר רגיל ₪199). מפתח הרישיון וקישור ההורדה מגיעים למייל תוך דקה.

- בלי בקשה לאפליקציית API ברשות המסים. מתחברים דרך האפליקציה המאושרת של MTN.
- בלי שרת ישראלי או ממסר להפעיל. כל פנייה לרשות המסים יוצאת מכתובת ישראלית, ולכן לא נחסמת כמו Worker שרץ בחו"ל.
- בלי שורת פקודה. אשף מקים בחשבון Cloudflare שלכם את מסד הנתונים, הקבצים, הכניסה והכתובת, בערך ב-3 דקות.
- הרצה חוזרת בהמשך מעדכנת, והנתונים נשארים.

[לרכישת תוכנת ההתקנה](https://get.open-ledger.dev/buy?lang=he)[או התקנה עצמית, בחינם](https://github.com/matanlevanon/open-ledger-il/blob/main/docs/deploy.md)

תוכנת ההתקנה היא הדרך בתשלום, המחוברת, להתקין את Open Ledger IL. קונים אותה פעם אחת בחנות, ומייל הרכישה מביא את מפתח הרישיון ואת קישור ההורדה. קודם קראו את [לפני ההתקנה](https://open-ledger.dev/help/before-you-start/).

## מה תוכנת ההתקנה חוסכת

התקנה מקוד המקור חינמית, ו[מדריך ההתקנה](https://github.com/matanlevanon/open-ledger-il/blob/main/docs/deploy.md) מסביר אותה. תוכנת ההתקנה מדלגת על החלקים הקשים:

- **בלי אפליקציית API ברשות המסים.** תוכנת ההתקנה מחברת אתכם דרך האפליקציה המאושרת של MTN. נכנסים עם המשתמש שלכם ברשות המסים וזהו.
- **בלי שרת בישראל.** רשות המסים חוסמת פניות מחוץ לישראל, ו-Cloudflare מריץ לא פעם את ה-Worker מפרנקפורט. לבד, מפעילים ממסר על שרת עם כתובת ישראלית. עם תוכנת ההתקנה, כל פנייה יוצאת דרך הנתיב הישראלי של MTN.
- **בלי שורת פקודה.** בלי Node.js, בלי wrangler, בלי מזהי מסד נתונים ובלי סודות להקליד. האשף מקים הכול בחשבון Cloudflare שלכם בערך ב-3 דקות.
- **עדכון בצעד אחד.** מריצים שוב את אותה תוכנת התקנה. היא מורידה את הלדג'ר העדכני, והנתונים נשארים.

## 1. מורידים ופותחים את תוכנת ההתקנה

1. לוחצים על קישור ההורדה במייל הרכישה. הקובץ הוא `MTN-Open-Ledger-Setup.exe`, בערך 100MB. שומרים אותו. הוא מוריד את הלדג'ר העדכני בזמן שהוא רץ, כך שאותו קובץ מתקין עכשיו ומעדכן בהמשך.
2. הקישור עובד 72 שעות ו-5 הורדות. אם הוא כבר לא עובד, פותחים אותו בכל זאת ולוחצים **Email me a fresh link**.
3. לוחצים פעמיים על הקובץ. Windows מציג **Windows protected your PC**. לוחצים **More info** ואז **Run anyway**. הקובץ עדיין לא חתום בתעודה בתשלום, ולכן Windows מזהיר על כל עותק חדש.
4. תוכנת ההתקנה נפתחת בדפדפן. משאירים פתוחים את הלשונית ואת החלון השחור הקטן עד הסוף. סגירה של אחד מהם עוצרת את ההתקנה.

## 2. מפתח רישיון

מדביקים את מפתח הרישיון ואת מספר העוסק. המפתח עובד רק למספר הזה.

לוחצים **Next**. תוכנת ההתקנה מורידה את הלדג'ר העדכני עם המפתח שלכם ובודקת שהוא מגיע מ-MTN ולא שונה. בסוף היא מציגה את הגרסה, למשל **Ledger 1.6.0 downloaded and checked.** אם שרת ההורדות לא עונה והמחשב הזה כבר הריץ את תוכנת ההתקנה, היא מציעה **Use the saved Ledger** עם הגרסה והתאריך.

## 3. חשבון Cloudflare

הלדג'ר רץ בחשבון Cloudflare שלכם. תוכנת ההתקנה מציגה שלושה שלבים, לפי הסדר.

1. **אין עדיין חשבון Cloudflare?** נרשמים ב-dash.cloudflare.com/sign-up עם המייל של העסק ומאשרים את המייל. מדלגים על ההצעה להוסיף אתר.
2. **מפעילים Zero Trust ו-R2.** לוחצים **Show me how** בשלב הזה. שניהם חינמיים ושניהם מבקשים כרטיס. שום דבר לא מחויב. לא יוצרים bucket, תוכנת ההתקנה עושה את זה. מסמנים **I did it**.
3. **יוצרים API token.** לפי [יצירת ה-API token ב-Cloudflare](https://open-ledger.dev/help/cloudflare-token/). כאן רוב האנשים נתקעים. מסמנים **I did it**.
4. מדביקים את הטוקן ולוחצים **Check token**. בוחרים את החשבון.
5. לא חובה, ב-Windows: מסמנים **Remember the token on this computer**. בעדכון הבא הטוקן ממולא לבד. הוא שמור מוצפן למשתמש ה-Windows שלכם, כך שכל מי שנכנס למחשב כמוכם יכול להשתמש בו. בלי הסימון מדביקים את הטוקן בכל פעם.

### Zero Trust ו-R2, צעד אחר צעד

הלחיצות לשלב 2, בלוח הבקרה של Cloudflare:

1. בתפריט השמאלי גוללים למטה לאזור **Protect & connect** ולוחצים **Zero Trust**. Cloudflare קוראת לדפים האלה **Cloudflare One**, ובתפריט עדיין כתוב Zero Trust.
2. בחשבון חדש נפתח קודם מסך הגדרה שמבקש team name. כותבים באותיות באנגלית, ספרות או מקפים, למשל שם העסק. זו תהיה כתובת הכניסה, `team-name.cloudflareaccess.com`. אם השם תפוס, מוסיפים ספרה.
3. בוחרים את התוכנית **Zero Trust Free**, ‏0$ בחודש עד 50 משתמשים, ומוסיפים כרטיס.
4. מדלגים על המדריכים **Get started** ו-**Discover** בדף ה-Overview. תוכנת ההתקנה מגדירה את הכניסה לבד.
5. בדיקה: ב-**Zero Trust > Overview**, תחת **Account details** מימין, מופיע **Team domain** שנגמר ב-`.cloudflareaccess.com`. אותו שם מופיע גם ב-**Zero Trust > Settings > Team domain**.
6. R2: בתפריט השמאלי, **Storage & databases > R2 Object Storage**. לוחצים **Purchase R2 Plan** ומאשרים את התוכנית החינמית. R2 פעיל כשהדף מציג את רשימת ה-buckets, גם אם היא ריקה.

## 4. דומיין או workers.dev

אחרי בדיקת הטוקן, תוכנת ההתקנה שואלת על הכתובת של הלדג'ר.

- **עם דומיין ב-Cloudflare:** מקלידים כתובת עליו, למשל `ledger.acme.co.il`. תוכנת ההתקנה יוצרת אותה.
- **בלי דומיין:** מסמנים **Use the free Cloudflare address instead of a domain** ובוחרים שם ל-workers.dev, למשל שם העסק באנגלית. הלקוחות רואים את הכתובת הזו בקישורים שאתם שולחים. מעבר לדומיין שלכם בהמשך משנה את הכתובת.

כשהחשבון כבר מריץ את הלדג'ר שלכם, הכתובת ממולאת ונעולה, עם ההודעה "This account already runs your Ledger".

## 5. פרטי העסק

1. ממלאים שם עסק, מייל של הבעלים וסוג עסק: עוסק פטור, עוסק מורשה או חברה בע"מ. הלדג'ר שואל שוב במסך הראשון שלו, אז טעות כאן קלה לתיקון.
2. תחת **More people who may sign in** מוסיפים את רואה החשבון או מייל נוסף שלכם, אחד בכל שורה. אפשר להוסיף אנשים גם אחר כך, ראו [גישה לרואה חשבון](https://open-ledger.dev/help/users/).

בעדכון, תוכנת ההתקנה קוראת את הפרטים האלה מהלדג'ר ומציגה אותם כסיכום. לוחצים **Edit details** כדי לשנות פרט. סוג העסק נעול: משנים אותו בלדג'ר, ב-**Settings > Tax**.

## 6. רשות המסים

בוחרים איך הלדג'ר מקבל מספרי הקצאה לחשבוניות מס. במהדורה המחוברת זה כבר ממולא: הלדג'ר מתחבר דרך MTN, בלי שום הקלדה. אחרי ההתקנה נכנסים פעם אחת עם המשתמש שלכם ברשות המסים, ראו [חיבור לרשות המסים](https://open-ledger.dev/help/tax-authority/).

## 7. תוספות

הכול לא חובה. כל כפתור **?** מסביר מאיפה להביא את המפתח.

- **קריאת הוצאות:** בוחרים Gemini או Anthropic ומדביקים את המפתח. מפתח Gemini מ-aistudio.google.com מתחיל ב-`AQ.`, מפתחות ישנים ב-`AIza`.
- **שליחת מיילים:** מפתח ה-API של Resend והשולח, בצורה `Business Name <billing@your-domain.co.il>`. ראו [שליחת מסמכים במייל](https://open-ledger.dev/help/email/).
- **התראות Slack:** כתובת ה-webhook.
- **Accounting firm: manage many client businesses:** מסמנים כדי לנהל את הספרים של הלקוחות בלדג'ר אחד. ה-**?** מציין את שתי העלויות: Cloudflare Workers Paid, ומקומות ב-Access מעל 50 משתמשים. ראו [למשרדי רואי חשבון](https://open-ledger.dev/help/for-accounting-firms/). עדכון שומר את המהדורה שהלדג'ר מריץ ומציג אותה.

מדלגים על מה שאין לכם. אפשר להוסיף אחר כך, ראו [הוספה או החלפה של מפתח אחרי ההתקנה](https://open-ledger.dev/help/keys-later/). בעדכון, ליד מפתח שכבר הוגדר כתוב **Already set. Leave empty to keep it.**

## 8. התקנה וסיום

1. בודקים את הסיכום ולוחצים **Install**. הסיכום מציג את גרסת הלדג'ר. בעדכון הכפתור הוא **Update**, והסיכום מציג את המעבר, למשל **Updates your Ledger from 1.5.0 to 1.6.0**. זה לוקח בערך 3 דקות.
2. המסך האחרון מציג את כתובת הלדג'ר ו-**MCP token**. מעתיקים את הטוקן עכשיו, או לוחצים על אחד מכפתורי ההורדה. ראו [חיבור Claude](https://open-ledger.dev/help/connect-claude/). איבדתם אותו? **Settings > MCP** בלדג'ר יוצר חדש.
3. הוא מציג גם את כתובת **תיבת המייל** להעברת קבלות. ראו [הכנסת הוצאות ללדג'ר](https://open-ledger.dev/help/expenses/).
4. תוכנת ההתקנה משאירה קובץ סיכום על שולחן העבודה, בלי סודות.
5. אם לא סימנתם **Remember the token on this computer**, מוחקים את ה-API token: ב-dash.cloudflare.com/profile/api-tokens, שלוש הנקודות ליד הטוקן, **Delete**. הלדג'ר לא צריך אותו. אם סימנתם, שומרים את הטוקן לעדכון הבא.

## עדכון בהמשך

מריצים שוב את אותה תוכנת התקנה על אותו חשבון Cloudflare. היא מורידה את הלדג'ר העדכני, מוצאת את הלדג'ר שלכם, ממלאת את הכתובת ואת פרטי העסק, שומרת את הנתונים והמפתחות, והכפתור האחרון הוא **Update**. באותו מחשב היא זוכרת גם את התשובות מההרצה הקודמת. ראו [עדכונים וגיבויים](https://open-ledger.dev/help/updates-backups/).

## הצעד הבא

[כניסה ראשונה והגדרות](https://open-ledger.dev/help/first-sign-in/).

עדיין תקועים? [כתבו לנו מעמוד המחירים.](https://open-ledger.dev/pricing/#setup)

## עוד עזרה

- [לפני ההתקנה: מה צריך להכין](https://open-ledger.dev/help/before-you-start/)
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
- [הוספה או החלפה של מפתח אחרי ההתקנה](https://open-ledger.dev/help/keys-later/)
- [עדכונים וגיבויים](https://open-ledger.dev/help/updates-backups/)
- [בעיות נפוצות ואיך פותרים אותן](https://open-ledger.dev/help/troubleshooting/)
- [הלדג'ר למשרדי רואי חשבון](https://open-ledger.dev/help/for-accounting-firms/)
- [עיצוב מסמכים](https://open-ledger.dev/help/document-design/)
- [מותגים כזהות מלאה](https://open-ledger.dev/help/brands/)
- [מעוסק לחברה בע"מ](https://open-ledger.dev/help/osek-to-company/)
- [איך מוצאים הגדרה](https://open-ledger.dev/help/settings/)

Source: https://open-ledger.dev/help/install/
