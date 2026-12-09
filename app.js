/* Dima Community — frontend. Public Supabase key only; security is enforced by schema.sql RLS. */
const $ = id => document.getElementById(id);
let supabaseClient = null, user = null, profile = null, authMode = "login", rows = [];
const configKey = "dc_supabase_config";
const roles = {admin:"Администратор", president:"Президент", vice_president:"Вице-президент", chief_reviewer:"Главный проверяющий", reviewer:"Проверяющий", observer:"Наблюдатель", applicant:"Участник"};
const reviewerRoles = ["admin","president","vice_president","chief_reviewer","reviewer"];
function show(id,on=true){$(id).classList.toggle("hidden",!on)}
function say(id,msg){$(id).textContent=msg}
function isReviewer(){return profile && reviewerRoles.includes(profile.role)}
function esc(s=""){return String(s).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]))}
function config(){try{return JSON.parse(localStorage.getItem(configKey)||"null")}catch{return null}}
function initClient(c){supabaseClient=window.supabase.createClient(c.url,c.key)}
function showSetup(){show("setup");show("auth",false);show("app",false)}
function showAuth(){show("setup",false);show("auth");show("app",false)}
function showApp(){show("setup",false);show("auth",false);show("app");show("userbar")}
async function start(){
 const c=config(); if(!c){showSetup();return}
 initClient(c);
 const {data:{session}}=await supabaseClient.auth.getSession();
 if(session){user=session.user;await loadProfile()} else showAuth();
 supabaseClient.auth.onAuthStateChange(async(_event,session)=>{if(session){user=session.user;await loadProfile()}else{user=null;profile=null;showAuth();show("userbar",false)}});
}
$("saveConfig").onclick=()=>{const url=$("projectUrl").value.trim(),key=$("publicKey").value.trim();if(!url.startsWith("https://")||!key){alert("Проверь URL и публичный ключ.");return}localStorage.setItem(configKey,JSON.stringify({url,key}));location.reload()};
document.querySelectorAll(".tab").forEach(b=>b.onclick=()=>{authMode=b.dataset.mode;document.querySelectorAll(".tab").forEach(x=>x.classList.toggle("active",x===b));$("authSubmit").textContent=authMode==="login"?"Войти":"Создать аккаунт";$("password").autocomplete=authMode==="login"?"current-password":"new-password";say("authMsg","")});
$("authSubmit").onclick=async()=>{const email=$("email").value.trim(),password=$("password").value;if(!email||password.length<6){say("authMsg","Укажи email и пароль минимум из 6 символов.");return}say("authMsg","Обработка…");let result=authMode==="login"?await supabaseClient.auth.signInWithPassword({email,password}):await supabaseClient.auth.signUp({email,password});if(result.error)say("authMsg",result.error.message);else if(authMode==="signup"&&!result.data.session)say("authMsg","Аккаунт создан. Подтверди email по письму, затем войди.");else say("authMsg","Успешно.")};
$("logout").onclick=()=>supabaseClient.auth.signOut();
async function loadProfile(){
 const {data,error}=await supabaseClient.from("profiles").select("id,email,display_name,role").eq("id",user.id).single();
 if(error){showAuth();say("authMsg","Не удалось загрузить профиль: "+error.message);return}
 profile=data;$("who").textContent=data.email+" · "+(roles[data.role]||data.role);say("roleText","Ваша роль: "+(roles[data.role]||data.role));
 $("listTitle").textContent=isReviewer()?"Все анкеты":"Мои анкеты";$("listHint").textContent=isReviewer()?"Общая очередь заявок — доступна проверяющим":"Здесь отображаются только ваши заявки";
 showApp();await loadApplications();
}
async function loadApplications(){
 $("applications").innerHTML='<div class="empty">Загрузка…</div>';
 let q=supabaseClient.from("applications").select("*").order("created_at",{ascending:false});
 if(!isReviewer())q=q.eq("user_id",user.id);
 const {data,error}=await q;
 if(error){$("applications").innerHTML='<div class="empty">Ошибка загрузки: '+esc(error.message)+'</div>';return}
 rows=data||[];$("totalCount").textContent=rows.length;$("pendingCount").textContent=rows.filter(x=>x.status==="pending").length;$("doneCount").textContent=rows.filter(x=>x.status!=="pending").length;
 if(!rows.length){$("applications").innerHTML='<div class="empty">Пока анкет нет. Отправьте первую заявку через форму.</div>';return}
 $("applications").innerHTML=rows.map(a=>`<article class="application">
 <div class="app-top"><div><h3>${esc(a.applicant_name)} · ${esc(a.position)}</h3><div class="meta">${new Date(a.created_at).toLocaleString("ru-RU")} · ${esc(a.applicant_email||"")}</div></div><span class="status ${a.status}">${a.status==="pending"?"На проверке":a.status==="approved"?"Одобрена":"Отклонена"}</span></div>
 <div class="detail"><b>Опыт:</b> ${esc(a.experience||"Не указан")}<br><br><b>Мотивация:</b> ${esc(a.motivation)}<br><br><b>Дополнительно:</b> ${esc(a.extra||"Нет")}${a.review_comment?`<br><br><b>Комментарий проверяющего:</b> ${esc(a.review_comment)}`:""}</div>
 ${isReviewer()&&a.status==="pending"?`<div class="comment"><input id="comment-${a.id}" placeholder="Комментарий / причина решения (необязательно)"></div><div class="actions"><button class="approve" onclick="decide('${a.id}','approved')">✓ Одобрить</button><button class="danger" onclick="decide('${a.id}','rejected')">✕ Отклонить</button></div>`:""}
 </article>`).join("");
}
window.decide=async(id,status)=>{
 const comment=$("comment-"+id)?.value.trim()||null;
 const {error}=await supabaseClient.from("applications").update({status,review_comment:comment,reviewed_by:user.id,reviewed_at:new Date().toISOString()}).eq("id",id);
 if(error){alert("Не удалось сохранить решение: "+error.message);return}
 await supabaseClient.from("application_reviews").insert({application_id:id,reviewer_id:user.id,decision:status,comment});
 await loadApplications();
};
$("applicationForm").onsubmit=async e=>{
 e.preventDefault();say("formMsg","Отправка…");
 const payload={user_id:user.id,applicant_email:user.email,applicant_name:$("applicantName").value.trim(),position:$("position").value,experience:$("experience").value.trim(),motivation:$("motivation").value.trim(),extra:$("extra").value.trim()};
 const {error}=await supabaseClient.from("applications").insert(payload);
 if(error){say("formMsg","Ошибка: "+error.message);return}
 $("applicationForm").reset();say("formMsg","Анкета отправлена и добавлена в общую базу.");await loadApplications();
};
$("refresh").onclick=loadApplications;
start().catch(e=>{showAuth();say("authMsg",e.message)});
