import crypto from "node:crypto";
import { commerceJson } from "@/lib/commerce/server";
import { verifyCronBearer } from "@/lib/cron/auth";
import { createSupabaseServerClients } from "@/lib/supabase/server";

type RpcClient={rpc:(name:string,args:Record<string,unknown>)=>Promise<{data:unknown;error:{message?:string}|null}>};

async function runAccrual() {
  const {admin}=createSupabaseServerClients();
  const {data,error}=await (admin as unknown as RpcClient).rpc('accrue_store_subscription_fees',{p_as_of:new Date().toISOString()});
  if(error)return commerceJson({error:error.message??'subscription_accrual_failed'},503);
  return commerceJson({result:data});
}

export async function GET(request:Request){
  const auth=verifyCronBearer(request.headers.get('authorization'));
  if(!auth.ok)return commerceJson({error:auth.error},auth.status);
  return runAccrual();
}

export async function POST(request:Request){
  const expected=process.env.CRON_SECRET?.trim() ?? "";
  if(!expected)return commerceJson({error:'cron_secret_not_configured'},503);
  const supplied=(request.headers.get('x-cron-secret') ?? request.headers.get('authorization')?.replace(/^Bearer\s+/iu,'') ?? '').trim();
  const a=Buffer.from(expected,'utf8');
  const b=Buffer.from(supplied,'utf8');
  if(!supplied||a.length!==b.length||!crypto.timingSafeEqual(a,b))return commerceJson({error:'forbidden'},403);
  return runAccrual();
}
