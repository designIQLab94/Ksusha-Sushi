import { firebaseConfig } from './firebase-config.mjs';
import { seedMenu, seedStock } from './data.mjs';
export const configured=Boolean(firebaseConfig?.projectId && firebaseConfig?.apiKey);
let db, auth, f, a;
if(configured){
 const {initializeApp}=await import('https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js');
 f=await import('https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js');
 a=await import('https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js');
 const app=initializeApp(firebaseConfig); db=f.getFirestore(app); auth=a.getAuth(app);
}
export const login=(email,password)=>a.signInWithEmailAndPassword(auth,email,password);
export const logout=()=>a.signOut(auth);
export const authChanged = fn => {
  if (!configured) return fn(null);

  return a.onAuthStateChanged(auth, user => {
    if (user) {
      fn(user);
    } else {
      a.signInAnonymously(auth).catch(error => {
        const message = document.getElementById("message");
        if (message) {
          message.hidden = false;
          message.className = "notice error";
          message.textContent = error.message;
        }
      });
    }
  });
};
const ref=(c,id)=>f.doc(db,c,id);
export async function publicMenu(){if(!configured)return seedMenu;const s=await f.getDocs(f.collection(db,'menuItems'));return s.docs.map(d=>({...d.data(),id:d.id})).sort((a,b)=>a.sort-b.sort);}
export async function initializeData(){
 // Transaction checks each document before inserting; existing stock is never reset.
 await f.runTransaction(db,async tx=>{const entries=[...seedMenu.map(d=>['menuItems',d]),...seedStock.map(d=>['stock',d])];const snapshots=await Promise.all(entries.map(([c,d])=>tx.get(ref(c,d.id))));entries.forEach(([c,d],i)=>{if(!snapshots[i].exists()){const {id,...value}=d;tx.set(ref(c,id),value);}});});
}
export function subscribe(c,fn,err){return f.onSnapshot(f.collection(db,c),s=>fn(s.docs.map(d=>({...d.data(),id:d.id}))),err);}
export async function createOrder(items){await f.addDoc(f.collection(db,'orders'),{items:items.map(({id,name,quantity,recipe})=>({id,name,quantity,recipe})),status:'New',createdAt:f.serverTimestamp(),completedAt:null,stockDeducted:false});}
export function requirements(items){const need={};for(const item of items){if(!Number.isInteger(item.quantity)||item.quantity<=0)throw Error('Invalid order quantity.');for(const r of item.recipe){need[r.ingredient]=(need[r.ingredient]||0)+r.quantity*item.quantity;}}return need;}
export async function prepare(id){await f.runTransaction(db,async tx=>{const orderRef=ref('orders',id),snap=await tx.get(orderRef);if(!snap.exists())throw Error('Order not found.');const order=snap.data();if(order.status!=='New'||order.stockDeducted)throw Error('This order has already been started.');const need=requirements(order.items);const entries=Object.entries(need);const stocks=await Promise.all(entries.map(([key])=>tx.get(ref('stock',key))));const shortages=entries.flatMap(([key,qty],i)=>{const s=stocks[i].data();return !s||s.quantity<qty?[`${s?.name||key}: need ${qty}, have ${s?.quantity||0} ${s?.unit||''}`]:[]});if(shortages.length)throw Error('Insufficient stock: '+shortages.join('; '));entries.forEach(([key,qty],i)=>{const s=stocks[i].data();tx.update(ref('stock',key),{quantity:s.quantity-qty});tx.set(f.doc(f.collection(db,'stockMovements')),{ingredient:key,change:-qty,reason:`Order ${id}`,createdAt:f.serverTimestamp()});});tx.update(orderRef,{status:'Preparing',stockDeducted:true,preparingAt:f.serverTimestamp()});});}
export async function ready(id){await f.runTransaction(db,async tx=>{const r=ref('orders',id),s=await tx.get(r);if(!s.exists()||s.data().status!=='Preparing')throw Error('Only preparing orders can be completed.');tx.update(r,{status:'Ready',completedAt:f.serverTimestamp()});});}
export async function delivery(id,qty){if(!Number.isFinite(qty)||qty<=0)throw Error('Enter a positive quantity.');await f.runTransaction(db,async tx=>{const r=ref('stock',id),s=await tx.get(r);if(!s.exists())throw Error('Ingredient not found.');tx.update(r,{quantity:s.data().quantity+qty});tx.set(f.doc(f.collection(db,'stockMovements')),{ingredient:id,change:qty,reason:'Delivery',createdAt:f.serverTimestamp()});});}
