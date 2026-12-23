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


## Customer home banners (added)
- Open `admin.html` and sign in using the platform admin account.
- In the platform admin dashboard, open **Customer home banner management**.
- Add a title, subtitle, optional HTTPS image URL, tag, button text, display order and active status.
- Choose an action: open a restaurant by its restaurant link ID, open a category (for example `Biryani` or `Shawarma`), or open a website URL.
- Save. The customer `delivery.html` home page listens to Firestore `banners` and updates live without a page refresh. Active banners rotate every 4.5 seconds; customers can use arrows, swipe and dots.
- To show real restaurant photos in **Popular Near You**, edit a restaurant from the platform admin dashboard and set **Customer home card photo URL**.
- The search placeholder rotates through food examples. The old All / Offers / Fast / Free delivery chips and home-page Veg switch have been removed.

### Firestore rules deployment
The `firestore.rules` file now includes a `banners` collection rule: customers can read banners, and only the platform admin (email configured in the existing `isAdmin()` rule) can add, edit or delete them. Publish the updated rules in Firebase Console or deploy them with Firebase CLI before using banner management.

### Menu price behaviour
The restaurant's menu price (`p`) remains the default customer price. The platform admin's optional home-delivery customer price (`dp`) overrides it only when a positive value is entered; leave it blank/zero to keep the restaurant menu price. Dine-in continues to use the restaurant menu price.
