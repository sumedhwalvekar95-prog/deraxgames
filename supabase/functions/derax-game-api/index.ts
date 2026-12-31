// Supabase Edge Function: derax-game-api
// Deploy with: supabase functions deploy derax-game-api
// Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY as function secrets (never in browser).
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
const cors={"Access-Control-Allow-Origin":"*","Access-Control-Allow-Headers":"authorization, x-client-info, apikey, content-type","Access-Control-Allow-Methods":"POST, OPTIONS"};
Deno.serve(async(req)=>{
 if(req.method==="OPTIONS")return new Response("ok",{headers:cors});
 try{
  const url=Deno.env.get("SUPABASE_URL")!, key=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const admin=createClient(url,key,{auth:{persistSession:false}});
  const body=await req.json();
  if(body.action==="identify"){
   let authUserId=null;
   if(body.auth_user_id){const token=req.headers.get("Authorization")?.replace(/^Bearer /,"");if(!token)throw new Error("Sign in required");const {data,error}=await admin.auth.getUser(token);if(error||data.user?.id!==body.auth_user_id)throw new Error("Invalid user session");authUserId=data.user.id;}
   const guestId=authUserId?null:String(body.guest_id||"");
   if(!authUserId&&!guestId)throw new Error("Guest ID missing");
   const lookup=authUserId?{auth_user_id:authUserId}:{guest_id:guestId};
   const {data:existing}=await admin.from("players").select("id,username,guest_id").match(lookup).maybeSingle();
   if(existing){const {data,error}=await admin.from("players").update({last_seen:new Date().toISOString(),username:String(body.username||existing.username).slice(0,24)}).eq("id",existing.id).select("id,username,guest_id").single();if(error)throw error;return Response.json(data,{headers:cors});}
   const {data,error}=await admin.from("players").insert({auth_user_id:authUserId,guest_id:guestId,email:body.email||null,username:String(body.username||"Player").slice(0,24),is_guest:!authUserId}).select("id,username,guest_id").single();if(error)throw error;return Response.json(data,{headers:cors});
  }
  if(body.action==="score"){
   const score=Number(body.score);if(!Number.isSafeInteger(score)||score<0||score>100000000)throw new Error("Invalid score");
   const game=String(body.game_slug||"");if(!["nexora","cosmos","deadfall"].includes(game))throw new Error("Invalid game");
   const {data:player,error:pe}=await admin.from("players").select("id").eq("id",body.player_id).single();if(pe||!player)throw new Error("Unknown player");
   const {error}=await admin.from("game_scores").insert({player_id:player.id,game_slug:game,score,metadata:body.metadata||{}});if(error)throw error;
   await admin.from("players").update({last_seen:new Date().toISOString(),total_games_played:1}).eq("id",player.id);
   return Response.json({ok:true},{headers:cors});
  }
  if(body.action==="leaderboard"){
   const game=String(body.game_slug||"");if(!["nexora","cosmos","deadfall"].includes(game))throw new Error("Invalid game");
   const {data,error}=await admin.rpc("get_leaderboard",{game});if(error)throw error;return Response.json({rows:data||[]},{headers:cors});
  }
  throw new Error("Unknown action");
 }catch(e){return Response.json({error:e.message||"Request failed"},{status:400,headers:cors});}
});
