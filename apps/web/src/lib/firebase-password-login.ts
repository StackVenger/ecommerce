/**
 * Customers register and sign in with email and password through Firebase.
 * Must match FIREBASE_PASSWORD_LOGIN in the API. Off: the shop's own login.
 *
 * Apart from the Firebase code, so that pages which only ask this don't
 * load it.
 */
export const firebasePasswordLogin = process.env.NEXT_PUBLIC_FIREBASE_PASSWORD_LOGIN === 'true';
