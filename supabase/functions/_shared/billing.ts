
import {createClient} from "npm:@supabase/supabase-js@2.49.4";
import {PDFDocument, StandardFonts, rgb} from "npm:pdf-lib@1.17.1";

const env=(k:string)=>Deno.env.get(k)||"";
const need=(k:string)=>{const v=env(k);if(!v)throw new Error("Billing configuration incomplete");return v;};
const db=()=>createClient(need("SUPABASE_URL"),need("SUPABASE_SERVICE_ROLE_KEY"),{auth:{persistSession:false,autoRefreshToken:false}});
const origin=()=>env("BILLING_APP_ORIGIN");
const cors=(req:Request)=>({"Access-Control-Allow-Origin":origin()&&req.headers.get("origin")===origin()?origin():"null","Access-Control-Allow-Headers":"authorization, apikey, content-type, x-client-info","Access-Control-Allow-Methods":"POST, OPTIONS","Vary":"Origin","Cache-Control":"no-store"});
class Fault extends Error {constructor(message:string,public status=400){super(message);}}
const json=(req:Request,data:unknown,status=200)=>Response.json(data,{status,headers:cors(req)});
const result=(r:any)=>{if(r.error)throw new Error("Billing database operation failed");return r.data;};
const plans:Record<string,{months:number,sku:number,platforms:number,price:number}>={
 Startup:{months:1,sku:80,platforms:1,price:850000},
 Growth:{months:2,sku:160,platforms:2,price:1400000},
 Gold:{months:3,sku:320,platforms:3,price:1700000}};
const platforms=new Set(["Flipkart","Amazon","Meesho","Shopsy","Myntra","AJIO","JioMart","Snapdeal","Nykaa","FirstCry","Tata CLiQ","IndiaMART","Blinkit","Zepto","Swiggy Instamart","BigBasket","Amazon Now","Flipkart Minutes"]);
function configuration(){
 const mode=env("BILLING_MODE");
 if(mode!=="test"&&mode!=="live")throw new Fault("Online billing is not enabled.",503);
 const key=need("RAZORPAY_KEY_ID");
 if(!key.startsWith(mode==="test"?"rzp_test_":"rzp_live_"))throw new Error("Payment key mode mismatch");
 need("RAZORPAY_KEY_SECRET");need("RAZORPAY_WEBHOOK_SECRET");need("RESEND_API_KEY");need("BILLING_EMAIL_FROM");
 let prices:Record<string,number>=Object.fromEntries(Object.entries(plans).map(([k,v])=>[k,v.price]));
 if(mode==="live"){
   // GST-registered billing is intentionally blocked pending compliant tax invoice design.
   if(env("BILLING_LIVE_CONFIRMED")!=="yes"||env("BILLING_PRODUCTION_REVIEWED")!=="yes"||env("BILLING_GST_STATUS")!=="unregistered")
     throw new Fault("Live billing requires approved prices and tax status.",503);
   prices=JSON.parse(need("BILLING_APPROVED_PRICES_PAISE"));
 }
 for(const k of Object.keys(plans))if(!Number.isSafeInteger(prices[k])||prices[k]<100||prices[k]>100000000)throw new Error("Invalid approved price");
 const merchantName=mode==="test"?"EcomRise (test)":need("BILLING_LEGAL_NAME");
 const merchantAddress=mode==="test"?"Test document - not a tax invoice":need("BILLING_LEGAL_ADDRESS");
 return {mode,key,prices,merchantName:printable(merchantName,100),merchantAddress:printable(merchantAddress,220)};
}
function printable(value:unknown,max:number){
 if(typeof value!=="string"||!value.trim()||value.trim().length>max||!/^[\x20-\x7e]+$/.test(value.trim()))throw new Fault("Use English/Latin billing text without line breaks.");
 return value.trim();
}
async function razor(path:string,body?:unknown){
 const response=await fetch("https://api.razorpay.com/v1/"+path,{method:body?"POST":"GET",
  headers:{Authorization:"Basic "+btoa(need("RAZORPAY_KEY_ID")+":"+need("RAZORPAY_KEY_SECRET")),"Content-Type":"application/json"},
  body:body?JSON.stringify(body):undefined,signal:AbortSignal.timeout(12000)});
 if(!response.ok)throw new Error("Payment provider unavailable");
 return response.json();
}
export async function verifySignature(raw:Uint8Array,signature:string,secret:string){
 if(!/^[a-fA-F0-9]{64}$/.test(signature))return false;
 const bytes=Uint8Array.from(signature.match(/../g)!,x=>parseInt(x,16));
 const key=await crypto.subtle.importKey("raw",new TextEncoder().encode(secret),{name:"HMAC",hash:"SHA-256"},false,["verify"]);
 return crypto.subtle.verify("HMAC",key,bytes,raw);
}
async function actor(req:Request,client:ReturnType<typeof db>){
 const token=req.headers.get("Authorization")?.match(/^Bearer (.+)$/)?.[1];
 if(!token)throw new Fault("Sign in required.",401);
 const {data,error}=await client.auth.getUser(token);
 if(error||!data.user)throw new Fault("Sign in required.",401);
 const u=data.user;
 const role=result(await client.from("staff_roles").select("role").eq("user_id",u.id).maybeSingle())?.role;
 const seller=result(await client.from("sellers").select("id,business_name").eq("owner_id",u.id).maybeSingle());
 return {u,role,seller};
}
const base64=(bytes:Uint8Array)=>{let str="";for(let i=0;i<bytes.length;i+=8192)str+=String.fromCharCode(...bytes.subarray(i,i+8192));return btoa(str);};
export async function makePdf(b:any){
 const pdf=await PDFDocument.create();
 const page=pdf.addPage([595.28,841.89]);
 const normal=await pdf.embedFont(StandardFonts.Helvetica),bold=await pdf.embedFont(StandardFonts.HelveticaBold);
 const ink=rgb(.10,.19,.30),blue=rgb(.08,.34,.65);
 const line=(t:string,y:number,size=11,font=normal,color=ink)=>page.drawText(t,{x:42,y,size,font,color});
 const wrap=(t:string,y:number)=>{let s="";for(const word of t.split(" ")){if(normal.widthOfTextAtSize(s+" "+word,11)>505){if(s){line(s,y);y-=15;s="";}let part="";for(const ch of word){if(normal.widthOfTextAtSize(part+ch,11)>505){line(part,y);y-=15;part="";}part+=ch;}s=part;}else{s+=(s?" ":"")+word;}}if(s){line(s,y);y-=15;}return y;};
 page.drawRectangle({x:0,y:745,width:595.28,height:97,color:blue});
 line("ECOMRISE",787,27,bold,rgb(1,1,1));
 line(b.mode==="test"?"TEST INVOICE - NO REAL PAYMENT":"Paid commercial invoice",763,13,bold,rgb(1,1,1));
 let y=718;
 y=wrap(b.merchant_name,y);y=wrap(b.merchant_address,y);y=wrap("Support: ecomrise4@gmail.com",y)-12;
 line("Invoice: "+b.invoice_number,y,14,bold);y-=22;
 line("Issued: "+new Date(b.paid_at).toLocaleString("en-IN",{timeZone:"Asia/Kolkata"}).replace(/[^\x20-\x7e]/g," "),y);y-=24;
 line("Billed to",y,12,bold);y-=17;
 y=wrap(b.customer_name,y);y=wrap(b.customer_email,y);y=wrap(b.customer_address,y)-12;
 line("Service",y,12,bold);y-=20;
 y=wrap(b.plan+" Plan | "+b.months+" month(s) | "+b.sku+" SKUs",y);
 y=wrap(b.platforms.join(", "),y)-15;
 line("Amount paid: INR "+(b.amount_paise/100).toFixed(2),y,19,bold,blue);y-=25;
 y=wrap(b.mode==="test"?"Test mode; no GST or monetary value.":"GST not charged (supplier not GST registered).",y)-8;
 y=wrap("Razorpay payment: "+b.razorpay_payment_id,y);y=wrap("Razorpay order: "+b.razorpay_order_id,y);
 pdf.setTitle(b.invoice_number);pdf.setCreationDate(new Date(b.paid_at));pdf.setModificationDate(new Date(b.paid_at));
 return base64(await pdf.save());
}
async function finish(client:ReturnType<typeof db>,b:any){
 if(!b.invoice_pdf){
   const encoded=await makePdf(b);
   result(await client.from("billing_orders").update({invoice_pdf:encoded}).eq("id",b.id).is("invoice_pdf",null));
   b=result(await client.from("billing_orders").select("*").eq("id",b.id).single());
 }
 if(b.email_sent_at)return;
 // Reserve a stable retry window; Resend deduplicates requests by key for 24 hours.
 if(!b.email_started_at){
   result(await client.from("billing_orders").update({email_started_at:new Date().toISOString()}).eq("id",b.id).is("email_started_at",null));
   b=result(await client.from("billing_orders").select("*").eq("id",b.id).single());
 }
 if(b.email_sent_at)return;
 if(Date.now()-Date.parse(b.email_started_at)>23*3600*1000){
   result(await client.from("billing_orders").update({email_last_error:"Automatic retry expired; check provider before manually resending."}).eq("id",b.id).is("email_sent_at",null));return;
 }
 try{
   const r=await fetch("https://api.resend.com/emails",{method:"POST",headers:{Authorization:"Bearer "+need("RESEND_API_KEY"),"Content-Type":"application/json","Idempotency-Key":"ecomrise-invoice/"+b.id},
    body:JSON.stringify({from:need("BILLING_EMAIL_FROM"),to:[b.customer_email],subject:(b.mode==="test"?"[TEST] ":"")+"EcomRise invoice "+b.invoice_number,
     text:"Thank you for choosing EcomRise. Your "+(b.mode==="test"?"test ":"")+"invoice is attached.",attachments:[{filename:b.invoice_number+".pdf",content:b.invoice_pdf}]}),signal:AbortSignal.timeout(12000)});
   if(!r.ok)throw new Error("Invoice email failed");
   const sent=await r.json();if(!sent.id)throw new Error("No email provider ID");
   result(await client.from("billing_orders").update({email_sent_at:new Date().toISOString(),email_provider_id:sent.id,email_last_error:null}).eq("id",b.id).is("email_sent_at",null));
 }catch{
   result(await client.from("billing_orders").update({email_last_error:"Email submission failed; webhook will retry."}).eq("id",b.id).is("email_sent_at",null));
   throw new Error("Email submission failed");
 }
}
export async function billing(req:Request){
 if(req.method==="OPTIONS")return new Response(null,{headers:cors(req)});
 if(req.method!=="POST")return json(req,{error:"Method not allowed"},405);
 if(req.headers.has("origin")&&req.headers.get("origin")!==origin())return json(req,{error:"Origin not allowed"},403);
 try{
   const client=db(), a=await actor(req,client);
   const input=await req.json();
   if(input.action==="history"){
     if(a.role&&a.role!=="admin")throw new Fault("Access denied.",403);
     let q=client.from("billing_orders").select("id,plan,platforms,amount_paise,mode,created_at,paid_at,invoice_number,pdf_ready,email_sent_at,email_last_error,razorpay_payment_id,customer_name").order("created_at",{ascending:false}).limit(100);
     if(a.role!=="admin")q=q.eq("owner_id",a.u.id);
     return json(req,{orders:result(await q)});
   }
   if(input.action==="download"){
     if(a.role&&a.role!=="admin")throw new Fault("Access denied.",403);
     let q=client.from("billing_orders").select("id,invoice_number,invoice_pdf,paid_at").eq("id",input.id);
     if(a.role!=="admin")q=q.eq("owner_id",a.u.id);
     const b=result(await q.maybeSingle());
     if(!b?.paid_at||!b.invoice_pdf)throw new Fault("Invoice not available.",404);
     return json(req,{filename:b.invoice_number+".pdf",pdf:b.invoice_pdf});
   }
   if(a.role||!a.seller)throw new Fault("Seller account required.",403);
   const cfg=configuration();
   if(input.action==="quote")return json(req,{mode:cfg.mode,plans:Object.fromEntries(Object.entries(plans).map(([k,p])=>[k,{...p,price:cfg.prices[k]}]))});
   if(input.action!=="order")throw new Fault("Unknown action.");
   const plan=plans[input.plan];
   if(!Object.hasOwn(plans,input.plan)||!plan||!Array.isArray(input.platforms)||input.platforms.length!==plan.platforms||new Set(input.platforms).size!==plan.platforms||input.platforms.some((p:unknown)=>typeof p!=="string"||!platforms.has(p)))throw new Fault("Invalid plan or marketplace selection.");
   if(!a.u.email||!a.u.email_confirmed_at)throw new Fault("Verified customer email required.");
   const email=printable(a.u.email,150);
   const b=result(await client.from("billing_orders").insert({seller_id:a.seller.id,owner_id:a.u.id,
    customer_name:printable(input.name,100),customer_address:printable(input.address,220),customer_email:email,
    merchant_name:cfg.merchantName,merchant_address:cfg.merchantAddress,plan:input.plan,months:plan.months,sku:plan.sku,platforms:input.platforms,
    amount_paise:cfg.prices[input.plan],mode:cfg.mode}).select("id,amount_paise").single());
   const order=await razor("orders",{amount:b.amount_paise,currency:"INR",receipt:b.id,partial_payment:false});
   if(!/^order_[A-Za-z0-9]+$/.test(order.id)||order.amount!==b.amount_paise||order.currency!=="INR")throw new Error("Invalid provider order");
   result(await client.from("billing_orders").update({razorpay_order_id:order.id}).eq("id",b.id));
   return json(req,{key:cfg.key,orderId:order.id,amount:b.amount_paise,mode:cfg.mode,email});
 }catch(e){return json(req,{error:e instanceof Fault?e.message:"Billing temporarily unavailable."},e instanceof Fault?e.status:503);}
}
export async function webhook(req:Request){
 if(req.method!=="POST")return new Response("Method not allowed",{status:405});
 try{
   const raw=new Uint8Array(await req.arrayBuffer());
   if(raw.length>262144||!await verifySignature(raw,req.headers.get("x-razorpay-signature")||"",need("RAZORPAY_WEBHOOK_SECRET")))return new Response("Invalid signature",{status:401});
   const event=JSON.parse(new TextDecoder().decode(raw));
   if(event.event!=="payment.captured")return new Response("Ignored",{status:200});
   const id=event.payload?.payment?.entity?.id;
   if(typeof id!=="string"||!/^pay_[A-Za-z0-9]+$/.test(id))return new Response("Invalid payment",{status:400});
   // Re-fetch captured payment from Razorpay; never trust browser data or webhook amount alone.
   const p=await razor("payments/"+id);
   if(p.id!==id||p.status!=="captured"||p.captured!==true||p.currency!=="INR"||!Number.isSafeInteger(p.amount)||!/^order_[A-Za-z0-9]+$/.test(p.order_id))throw new Error("Payment not captured");
   const key=need("RAZORPAY_KEY_ID");
   const mode=key.startsWith("rzp_test_")?"test":key.startsWith("rzp_live_")?"live":null;
   if(!mode)throw new Error("Invalid provider key mode");
   const client=db();
   const existing=result(await client.from("billing_orders").select("id").eq("razorpay_order_id",p.order_id).maybeSingle());
   if(!existing)return new Response("Ignored unrelated payment");
   const b=result(await client.rpc("billing_capture",{p_order:p.order_id,p_payment:id,p_amount:p.amount,p_mode:mode}));
   await finish(client,b);
   return new Response("OK");
 }catch{return new Response("Retry billing processing",{status:503});}
}
