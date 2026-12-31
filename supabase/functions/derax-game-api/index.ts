import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
const cors={"Access-Control-Allow-Origin":"*","Access-Control-Allow-Headers":"authorization, x-client-info, apikey, content-type","Access-Control-Allow-Methods":"POST, OPTIONS"};
const json=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers:{...cors,"Content-Type":"application/json"}});
Deno.serve(async(req)=>{
 if(req.method==="OPTIONS") return new Response("ok",{headers:cors});
 if(req.method!=="POST") return json({error:"Method not allowed"},405);
 try {
  const url=Deno.env.get("SUPABASE_URL");
  const service=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const anon=Deno.env.get("SUPABASE_ANON_KEY");
  if(!url||!service||!anon) throw new Error("Server secrets missing: check Edge Function secrets");
  const auth=req.headers.get("Authorization")||"";
  const token=auth.replace(/^Bearer\s+/i,"");
  if(!token||token===anon) return json({error:"A valid Supabase session is required. Enable Anonymous Sign-Ins."},401);
  const verifier=createClient(url,anon,{auth:{persistSession:false,autoRefreshToken:false}});
  const {data:{user},error:authError}=await verifier.auth.getUser(token);
  if(authError||!user) return json({error:"Invalid or expired session. Refresh the page and sign in again."},401);
  const admin=createClient(url,service,{auth:{persistSession:false,autoRefreshToken:false}});
  const body=await req.json();
  const allowed=["nexora","cosmos","deadfall"];
  const username=String(body.username||user.user_metadata?.username||user.email?.split("@")[0]||"Guest").trim().slice(0,24)||"Guest";
  const {data:player,error:playerError}=await admin.from("players").upsert({auth_user_id:user.id,email:user.email||null,username,is_guest:!user.email,last_seen:new Date().toISOString()},{onConflict:"auth_user_id"}).select("id,username").single();
  if(playerError) throw playerError;
  if(body.action==="identify") return json(player);
  if(body.action==="leaderboard") {
   const game=String(body.game_slug||""); if(!allowed.includes(game)) return json({error:"Invalid game"},400);
   const {data,error}=await admin.rpc("get_leaderboard",{game}); if(error) throw error; return json({rows:data||[]});
  }
  if(body.action==="score") {
   const game=String(body.game_slug||""); const score=Number(body.score);
   if(!allowed.includes(game)) return json({error:"Invalid game"},400);
   if(!Number.isSafeInteger(score)||score<0||score>100000000) return json({error:"Invalid score"},400);
   const meta=body.metadata&&typeof body.metadata==="object"?body.metadata:{};
   const {error}=await admin.from("game_scores").insert({player_id:player.id,game_slug:game,score,metadata:meta}); if(error) throw error;
   const {error:statsError}=await admin.rpc("record_player_game",{p_player_id:player.id,p_score:score}); if(statsError) throw statsError;
   return json({ok:true});
  }
  return json({error:"Unknown action"},400);
 } catch(e) { console.error("DERAX API error:",e); return json({error:e instanceof Error?e.message:"Request failed"},500); }
});
