import {verifySignature,makePdf} from "./billing.ts";
import {PDFDocument} from "npm:pdf-lib@1.17.1";
function assert(condition:boolean){if(!condition)throw new Error("assertion failed");}
Deno.test("valid signature and modified/wrong-secret/malformed signatures",async()=>{
 const raw=new TextEncoder().encode('{"event":"payment.captured"}');
 const key=await crypto.subtle.importKey("raw",new TextEncoder().encode("test-secret"),{name:"HMAC",hash:"SHA-256"},false,["sign"]);
 const sig=Array.from(new Uint8Array(await crypto.subtle.sign("HMAC",key,raw))).map(v=>v.toString(16).padStart(2,"0")).join("");
 assert(await verifySignature(raw,sig,"test-secret"));
 assert(!await verifySignature(raw,sig,"wrong"));
 assert(!await verifySignature(new TextEncoder().encode("tampered"),sig,"test-secret"));
 assert(!await verifySignature(raw,"bad","test-secret"));
});
Deno.test("test PDF opens and has a single page",async()=>{
 const pdf=await makePdf({mode:"test",merchant_name:"EcomRise (test)",merchant_address:"Test only",invoice_number:"TEST-2026-000000001",paid_at:"2026-12-24T15:00:00Z",customer_name:"Test customer",customer_email:"test@example.com",customer_address:"Test address",plan:"Startup",months:1,sku:80,platforms:["Flipkart"],amount_paise:850000,razorpay_order_id:"order_test",razorpay_payment_id:"pay_test"});
 const bytes=Uint8Array.from(atob(pdf),c=>c.charCodeAt(0));
 assert((await PDFDocument.load(bytes)).getPageCount()===1);
});
