import test from 'node:test';
import assert from 'node:assert/strict';
import {gateway} from '../supabase/functions/marsx-pilot-gateway/handler.ts';
const user='usr_'+'b'.repeat(32), install='node-'+'a'.repeat(32), device='psx_1234abcd';
const key='psx_SERVER_ONLY_TEST_ACCOUNT_KEY', refresh='r'.repeat(48);
function fixture() {
 const state={enabled:true,last_request_ms:0,refresh_hash:null}; const forwarded=[];
 const store={lock:async fn=>fn(state,async s=>Object.assign(state,s))};
 const env=k=>({MARSX_FARMER_OPERATOR_USER_ID:user,PROXIES_SX_FARMER_API_KEY:key})[k];
 let identity={ok:true,user:{user_id:user}};
 const transport=async (url,options)=>{
  if(url.endsWith('/auth/me')) return Response.json(identity);
  forwarded.push(JSON.parse(options.body));
  return Response.json({device:{deviceId:device},token:'t'.repeat(48),refreshToken:forwarded.length > 1 ? 'n'.repeat(48) : refresh,apiKey:key});
 };
 return {state,forwarded,handler:gateway(env,store,transport),setIdentity:x=>identity=x};
}
function request(body={},path='/peer/register',extra={}) {
 return new Request('https://example.test/functions/v1/marsx-pilot-gateway'+path,{method:'POST',headers:{authorization:'Bearer '+'s'.repeat(48),'x-install-id':install,'x-marsx-consent':'explicit-start-v1',...extra},body:JSON.stringify({deviceId:device,sdkVersion:'1.3.2',...body})});
}
test('account key stays upstream; first phone binds; second phone cannot enroll',async()=>{
 const f=fixture(); const response=await f.handler(request({apiKey:'attacker-supplied'}));
 assert.equal(response.status,201); assert.equal(f.forwarded[0].apiKey,key);
 assert.equal(f.forwarded[0].userId,user); assert.equal((await response.text()).includes(key),false);
 assert.equal(f.state.install_id,install); assert.equal(f.state.device_id,device);
 assert.equal((await f.handler(request({},'/peer/register',{'x-install-id':'node-'+'c'.repeat(32)}))).status,403);
 assert.equal(f.forwarded.length,1);
});
test('auth, consent, operator, kill switch and routes fail closed',async()=>{
 const f=fixture();
 assert.equal((await f.handler(request({},'/peer/register',{authorization:''}))).status,401);
 assert.equal((await f.handler(request({},'/peer/register',{'x-marsx-consent':''}))).status,403);
 assert.equal((await f.handler(request({},'/peer/devices/x/request-payout'))).status,404);
 f.setIdentity({ok:true,user:{user_id:'usr_'+'c'.repeat(32)}});
 assert.equal((await f.handler(request())).status,403);
 f.setIdentity({ok:true,user:{user_id:user}}); f.state.enabled=false;
 assert.equal((await f.handler(request())).status,503); assert.equal(f.forwarded.length,0);
});
test('refresh belongs to registered device, rate limits survive calls, tokens rotate',async()=>{
 const f=fixture(); await f.handler(request());
 assert.equal((await f.handler(request())).status,429);
 f.state.last_request_ms=0;
 assert.equal((await f.handler(request({refreshToken:'bad'.repeat(16)},'/peer/token/'+device+'/refresh'))).status,403);
 assert.equal(f.forwarded.length,1);
 const response=await f.handler(request({refreshToken:refresh},'/peer/token/'+device+'/refresh'));
 assert.equal(response.status,200); assert.deepEqual(f.forwarded[1],{refreshToken:refresh});
 assert.equal(f.state.refresh_hash.length,64); assert.notEqual(f.state.refresh_hash,refresh);
 assert.equal((await response.json()).refreshToken,'n'.repeat(48));
 f.state.last_request_ms=0;
 assert.equal((await f.handler(request({refreshToken:refresh},'/peer/token/'+device+'/refresh'))).status,403);
});
