# Restaurant ordering app (Firebase, free plan)

Customer link:  https://YOUR-SITE/?r=restaurant-id   (menu, order, live tracking)
Owner panel:    https://YOUR-SITE/admin.html         (login, live orders, edit menu)

## Setup (one time, ~20 minutes)
1. console.firebase.google.com > Add project (Spark/free plan).
2. Build > Firestore Database > Create database (production mode, region asia-south1).
3. Build > Authentication > Get started > enable Email/Password.
   Users tab > Add user (one per restaurant owner: email + password).
4. Project settings > Your apps > Web (</>) > copy the config into firebase-config.js.
5. Install Node.js, then in this folder run:
     npm install -g firebase-tools
     firebase login
     firebase init   (choose Hosting + Firestore, keep existing files, public dir ".", do not overwrite)
     firebase deploy
6. Open YOUR-SITE/admin.html, log in, create the restaurant, add the menu, share the customer link.

## Notes
- Prices are calculated in the browser. The owner sees every item and total, so check orders before preparing.
- Sign-ups are not exposed in the app. Owners are added by you in the Firebase console.
- Check Firebase free-plan limits and pricing yourself before launch.
- Next features: WhatsApp alerts (Interakt/WATI), Razorpay payments, loyalty, delivery boy page.

## Version 2 additions
- Customers log in with mobile number (OTP). Enable Authentication > Sign-in method > Phone.
- Add your hosting domain (e.g. username.github.io) in Authentication > Settings > Authorized domains. Phone login needs it.
- Phone OTP SMS has free limits and may need a paid plan. Check current Firebase limits. For testing, add "Phone numbers for testing" under the Phone provider.
- Owner info: description, offers, loyalty (free reward after N completed visits), delivery boys (name + phone). All editable in admin.html.
- Loyalty counts completed orders (Delivered/Served) per customer phone per restaurant. Reward use is shown to the owner on the order. The owner gives the free item.
- Republish firestore.rules after updating files.
- Owner and customer logins share one browser session. Test the customer side in another browser or a private tab.
