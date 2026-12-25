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

Billing: commission = 15% of completed item sales (default). Change it in admin > Platform settings, or per restaurant in Edit details. Collect it yourself (UPI).


## Customer home banner image upload
1. In Firebase Console, open Storage and click Get started if Storage has not been enabled yet.
2. Open Storage > Rules, paste the contents of `storage.rules`, and Publish. This allows public banner image reads and restricts uploads/deletes to the platform admin email configured in `firebase-config.js` / `firestore.rules`.
3. In Firestore Rules, publish the updated `firestore.rules` file. It adds public read and admin-only write access for the `banners` collection.
4. Deploy the updated project to Netlify. Sign in to `admin.html` using the platform admin account, open Customer home banners, choose an image from your phone, and save.
5. Banner images must be JPG, PNG or WEBP and no larger than 8 MB. The customer `delivery.html` home page listens to the `banners` collection in real time and shows active banners with auto-rotation, swipe, arrows and dots.
