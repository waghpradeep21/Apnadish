import { auth, esc } from "./firebase.js";
import { RecaptchaVerifier, signInWithPhoneNumber } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
const PHONE_LOGIN = false;   // set to true after Firebase Blaze plan + Phone provider are enabled
let rv = null, cr = null;
export async function sendOtp(p10) {
  try {
    if (!rv) rv = new RecaptchaVerifier(auth, "rc", { size: "invisible" });
    cr = await signInWithPhoneNumber(auth, "+91" + p10, rv);
    return "";
  } catch (e) { try { rv && rv.clear(); } catch (_) {} rv = null; return e.code || "error"; }
}
export async function verifyOtp(code) { try { await cr.confirm(code); return true; } catch (e) { return false; } }
export const errText = c => c === "auth/billing-not-enabled" ? "Mobile OTP is not enabled yet. Please use Google login below."
  : c === "auth/too-many-requests" ? "Too many attempts. Please try again later."
  : c === "auth/invalid-phone-number" ? "Invalid mobile number."
  : "Could not send OTP (" + c + "). Try again or use Google login.";
export function loginHTML(st, extra = "") {
  if (!PHONE_LOGIN) return `<div class="card"><b>Login to order</b>${extra}<button class="big gbtn" data-a="g" style="margin-top:10px">Continue with Google</button><div class="err">${esc(st.msg || "")}</div></div>`;
  return `<div class="card"><b>Login with mobile number</b><div class="mu">Login once. You stay logged in on this phone.</div>${extra}` + (st.step === 0
    ? `<input id="lp" type="tel" inputmode="numeric" maxlength="10" placeholder="10-digit mobile number" value="${esc(st.phone || "")}" style="margin-top:10px"><button class="big" data-a="sendotp">Send OTP</button>`
    : `<input id="otp" type="tel" inputmode="numeric" maxlength="6" autocomplete="one-time-code" placeholder="Enter OTP" style="margin-top:10px"><button class="big" data-a="verify">Verify and continue</button><button data-a="chg" style="margin-top:8px;width:100%">Change number</button>`) +
    `<div class="err">${esc(st.msg || "")}</div><div class="mu" style="text-align:center;margin:8px 0 6px">or</div><button class="big gbtn" data-a="g">Continue with Google</button></div>`;
}
