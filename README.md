# Multi-restaurant ordering platform (Firebase free plan)

Pages
- admin.html     : platform admin (creates restaurants + logins, monthly summary/fees) and restaurant dashboard (same login page)
- index.html?r=ID: one restaurant (customer). Shows only that restaurant.
- delivery.html  : all restaurants, home delivery list.

Setup
1. Authentication > Sign-in method: enable Email/Password and Google. (Phone can stay off.)
2. Authentication > Settings > Authorized domains: add your github.io domain (needed for Google login).
3. Put your admin email in firebase-config.js (ADMIN_EMAIL) and in firestore.rules (isAdmin). Publish the rules.
4. Admin login at admin.html with the admin email + password. Create restaurants there (username + temporary password).
5. Restaurant logs in with username + password and must change the password first.

Billing: fee = 10% of completed sales if monthly sales > Rs 10,000, otherwise the restaurant's flat monthly plan (default Rs 499). Collect it yourself (UPI).
