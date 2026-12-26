import { db, auth, esc, isCustomer } from "./firebase.js";
import { loginHTML as phoneLogin, sendOtp, verifyOtp, errText } from "./phoneauth.js";
import { onAuthStateChanged, GoogleAuthProvider, signInWithPopup } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import { chooseLocation } from "./mappick.js";
import { localDate } from "./route.js";
import { collection, addDoc, serverTimestamp, doc, getDoc } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
const app=document.getElementById('app');
let user=null, authReady=false, loginStep=0, loginPhone='', loginMsg='', kind='one', qty='1', slot='Morning', busy=false, loc=null, locMsg='', area={};
getDoc(doc(db,'settings','platform')).then(s=>{if(s.exists()){area=s.data();setTimeout(()=>render())}}).catch(()=>{});
const far=()=>{if(!(area.milkKm>0)||!loc)return 0;const x=(loc.lng-area.milkLng)*area.milkCos*111.32,y=(loc.lat-area.milkLat)*110.57,d=Math.hypot(x,y);return d>area.milkKm?d:0};
const price=()=>qty==='1'?90:45;
const milkFee=()=>area.milkFee??10;
const rupee=n=>'₹'+Number(n).toLocaleString('en-IN');
// earliest delivery date in local (India) time: tomorrow, or day after tomorrow once it is 9 PM
const tomorrow=()=>{const d=new Date();d.setDate(d.getDate()+(d.getHours()>=21?2:1));return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0')};
// customer can pick any start date from the earliest possible one up to 60 days ahead
let picked='';
// one-time milk can be delivered today (instant); weekly/monthly still need the previous-day booking
const outDate=()=>area.milkOutDate||'';
const firstDate=()=>kind==='one'?localDate():tomorrow();
const startDate=()=>{if(picked>=firstDate())return picked;let d=firstDate();if(kind==='one'&&d===outDate())d=localDate(1);return d};
const isOut=()=>kind==='one'&&startDate()===outDate();
const slots=()=>{if(kind!=='one'||startDate()!==localDate())return ['Morning','Evening'];const h=new Date().getHours(),l=[];if(h>=6&&h<21)l.push('Now');if(h<17)l.push('Evening');return l};
const slotName=v=>v==='Now'?'⚡ Now':v;
const slotSub=v=>v==='Now'?'Instant delivery':v+' delivery';
const lastDate=()=>{const d=new Date(tomorrow()+'T12:00:00');d.setDate(d.getDate()+60);return d.toISOString().slice(0,10)};
const nice=v=>new Date(v+'T12:00:00').toLocaleDateString('en-IN',{day:'numeric',month:'short',year:'numeric'});
const addDays=(v,n)=>{const d=new Date(v+'T12:00:00');d.setDate(d.getDate()+n);return d.toISOString().slice(0,10)};
function render(){
 const typed={};['milk-name','milk-phone','milk-address'].forEach(id=>{const e=document.getElementById(id);if(e)typed[id]=e.value});
 const sl=slots(); if(sl.length&&!sl.includes(slot))slot=sl[0];
 const base=price(), days=kind==='weekly'?7:kind==='monthly'?30:1, free=kind==='monthly'?2:0, total=base*(days-free)+(kind==='one'?milkFee():0);
 app.innerHTML=`<div class="shead"><a href="delivery.html" style="text-decoration:none;color:inherit">‹ Back to ApnaDish</a><div class="brand" style="margin-top:12px"><div class="hmark"><img src="logo-mark.png" alt="ApnaDish"></div><div><b>ApnaDish Milk</b><div class="loc">Fresh milk delivered to your home</div></div></div></div>
 <main style="max-width:620px;margin:14px auto;padding:0 14px 30px">
 <section class="card" role="note" style="margin-bottom:12px;background:linear-gradient(120deg,#fff2d9,#ffe0bd);border:2px solid #f28a35;color:#552b0a;padding:14px 15px">
 <div style="font-size:16px;font-weight:900">⚡ One-time milk: order now, get it today</div><div style="font-size:13px;margin-top:4px">Weekly and monthly plans: book before 9:00 PM on the previous day.</div></section>
 ${outDate()&&outDate()>=localDate()?`<section class="card err" style="margin-bottom:12px"><b>🚫 Milk is out of stock ${outDate()===localDate()?'today':'on '+nice(outDate())}.</b><div>One-time orders for that day are closed. You can book another date.</div></section>`:''}
 <section class="card" style="background:linear-gradient(135deg,#e8f6ff,#fff);color:#183b2b"><div style="display:flex;align-items:center;gap:14px"><div class="milk-illustration"><svg viewBox="0 0 80 80" width="76" height="76" aria-hidden="true"><path d="M27 12h26l-4 13 10 12v31H21V37l10-12z" fill="#fff" stroke="#4386a8" stroke-width="3"/><path d="M31 12h18v8H31z" fill="#4386a8"/><path d="M25 42h30v19H25z" fill="#b9e6f7"/><path d="M40 44c-8 9-6 14 0 14s8-5 0-14z" fill="#fff"/></svg></div><div><h2 style="margin:0 0 5px">Daily Milk, Delivered Fresh</h2><div>500 ml ₹45 · 1 Litre ₹90</div><small>Choose one-time, weekly or monthly delivery.</small></div></div></section>
 ${!user?loginHTML():`<section class="card"><h3 style="margin-top:0">Choose your plan</h3><div class="milk-plans"><button data-plan="one" class="${kind==='one'?'selected':''}"><b>One-time</b><small>₹${milkFee()} delivery</small></button><button data-plan="weekly" class="${kind==='weekly'?'selected':''}"><b>Weekly</b><small>7 days · Free delivery</small></button><button data-plan="monthly" class="${kind==='monthly'?'selected':''}"><b>Monthly</b><small>30 days · 2 free milk days</small></button></div>
 <label class="mu">Daily quantity</label><div class="milk-plans qty"><button data-qty="500" class="${qty==='500'?'selected':''}"><b>500 ml</b><small>₹45 / day</small></button><button data-qty="1" class="${qty==='1'?'selected':''}"><b>1 Litre</b><small>₹90 / day</small></button></div>
 <label class="mu">Delivery slot</label><div class="milk-plans qty">${sl.map(v=>`<button data-slot="${v}" class="${slot===v?'selected':''}"><b>${slotName(v)}</b><small>${slotSub(v)}</small></button>`).join('')||'<div class="mu">No delivery time left today. Please choose another date.</div>'}</div>
 <div class="milk-note"><b>Monthly member benefit</b><br>15th &amp; 30th day: one extra free delivery of your selected quantity. Free milk benefit applies only to monthly subscriptions.</div>
 <label class="mu">Start / delivery date</label><input id="milk-date" type="date" min="${firstDate()}" max="${lastDate()}" value="${startDate()}" style="width:100%;margin:6px 0 12px">
 <label class="mu">Customer name</label><input id="milk-name" placeholder="Your name" value="${esc(user.displayName||'')}" style="width:100%;margin:6px 0 12px">
 <label class="mu">Mobile number</label><input id="milk-phone" type="tel" maxlength="10" placeholder="10-digit mobile number" value="${esc((user.phoneNumber||'').replace(/\D/g,'').slice(-10))}" style="width:100%;margin:6px 0 12px">
 <label class="mu">Delivery address</label><textarea id="milk-address" rows="3" placeholder="House no., street, area, landmark" style="width:100%;margin:6px 0 12px"></textarea>
 <button data-action="loc" style="width:100%;margin-bottom:6px">📍 Use my current location</button><button data-action="map" style="width:100%;margin-bottom:6px">🗺️ Choose another place on map</button>${loc?'<div class="mu">✅ Location confirmed</div>':'<div class="mu">Set and confirm your location (required)</div>'}<div class="mu" style="margin-bottom:8px">${esc(locMsg)}</div>
 <div class="milk-total"><div><span class="mu">${kind==='one'?'Milk + delivery':'Subscription total'}</span><b>${rupee(total)}</b></div><small>${days} days · ${days-free} paid milk days${free?` · ${free} free milk days`:''}${kind==='one'?' · ₹'+milkFee()+' delivery':''}</small></div>
 <button class="big" data-action="order" ${busy||isOut()||!sl.length?'disabled':''}>${busy?'Please wait…':isOut()?'Out of stock':kind==='one'?'Place milk order':'Start subscription'}</button><p class="mu" style="font-size:12px;margin-bottom:0">Selected delivery date: <b>${nice(startDate())}</b>${days>1?` · Last delivery: <b>${nice(addDays(startDate(),days-1))}</b>`:''}${kind==='one'?'':'. Book before 9:00 PM on the previous day'}.</p></section>`}
 <p class="mu" style="text-align:center;font-size:12px">ApnaDish Milk Service</p></main>`;
 for(const id in typed){const e=document.getElementById(id);if(e)e.value=typed[id]}
}
function loginHTML(){return phoneLogin({step:loginStep,phone:loginPhone,msg:loginMsg},'<div class="mu">Login to order milk or start a subscription.</div>')}
app.addEventListener('click',async e=>{const b=e.target.closest('button[data-plan],button[data-qty],button[data-slot],button[data-action],button[data-a]');if(!b)return;
 if(b.dataset.plan){kind=b.dataset.plan;render()} else if(b.dataset.qty){qty=b.dataset.qty;render()} else if(b.dataset.slot){slot=b.dataset.slot;render()}
 else if(b.dataset.action==='order') await place();
 else if(b.dataset.action==='loc') await setLocation(true);
 else if(b.dataset.action==='map') await setLocation(false);
 else if(b.dataset.a==='g'){try{await signInWithPopup(auth,new GoogleAuthProvider())}catch(x){loginMsg=x.code||'Login failed';render()}}
 else if(b.dataset.a==='sendotp'){const p=(document.getElementById('lp')?.value||'').replace(/\D/g,'').slice(-10);loginPhone=p;if(p.length!==10){loginMsg='Enter a valid 10-digit mobile number';return render()}loginMsg='Sending OTP…';render();const er=await sendOtp(p);loginMsg=er?errText(er):'OTP sent';if(!er)loginStep=1;render()}
 else if(b.dataset.a==='verify'){const ok=await verifyOtp(document.getElementById('otp')?.value||'');if(!ok){loginMsg='Invalid OTP';render()}}
 else if(b.dataset.a==='chg'){loginStep=0;loginMsg='';render()}
});
app.addEventListener('change',e=>{if(e.target.id==='milk-date'){picked=e.target.value;render()}});
async function setLocation(useGps){const p=await chooseLocation({useGps,start:loc,centre:area.milkKm>0?{lat:area.milkLat,lng:area.milkLng}:null,limitKm:area.milkKm||0});if(p){loc=p;locMsg='';render()}}
async function place(){if(!user){return render()}const name=document.getElementById('milk-name')?.value.trim(),phone=document.getElementById('milk-phone')?.value.replace(/\D/g,'').slice(-10),address=document.getElementById('milk-address')?.value.trim(),date=document.getElementById('milk-date')?.value;
 if(!name||phone.length!==10||!address||!date){alert('Please enter name, valid mobile number, delivery address and date.');return}
 if(!loc){alert('Please set and confirm the delivery location first.');await setLocation(true);return}
 if(far()){alert(`Sorry, we deliver milk only within ${area.milkKm} km.`);return}
 const chosen=new Date(date+'T12:00:00'),min=new Date(firstDate()+'T00:00:00');if(date>lastDate()){alert('Please choose a date within the next 60 days.');return}
 if(chosen<min){alert('Orders for that date are closed. Please refresh and try again.');return}
 if(kind==='one'&&date===outDate()){alert('Sorry, milk is out of stock for that day.');return}
 if(!slots().includes(slot)){alert('This delivery time is not available now. Please choose again.');render();return}
 const days=kind==='weekly'?7:kind==='monthly'?30:1,free=kind==='monthly'?2:0,unit=price(),total=unit*(days-free)+(kind==='one'?milkFee():0),payload={uid:user.uid,customerName:name,phone,address,loc,quantityMl:qty==='1'?1000:500,unitPrice:unit,plan:kind,days,freeMilkDays:free,freeMilkDates:kind==='monthly'?[15,30]:[],deliverySlot:slot,startDate:date,total,deliveryFee:kind==='one'?milkFee():0,status:'pending',createdAt:serverTimestamp()};
 busy=true;render();try{await addDoc(collection(db,kind==='one'?'milkOrders':'milkSubscriptions'),payload);alert(kind==='one'?'Milk order placed successfully!':'Monthly/weekly subscription request submitted!');location.href='delivery.html'}catch(e){alert('Could not place request: '+(e.code||e.message));busy=false;render()}}
onAuthStateChanged(auth,u=>{user=isCustomer(u)?u:null;authReady=true;render()});render();
