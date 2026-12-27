import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { SUPABASE_URL, SUPABASE_ANON_KEY } from "./config.js";

const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true }
});
const $ = (s) => document.querySelector(s);
const esc = (v="") => String(v).replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
let currentUser = null, currentRole = null, currentStatus = null, currentConversation = null, activeAdminConversation = null;

function notice(message, kind="info") {
  const el=$("#notice");
  if (!el) return;
  el.textContent=message; el.className="notice "+kind; el.hidden=false;
}
function clearNotice(){const el=$("#notice"); if(el) el.hidden=true;}
function setBusy(button,busy,label="Procesando…"){
  if(!button)return;
  if(busy){button.dataset.old=button.textContent;button.disabled=true;button.textContent=label;}
  else{button.disabled=false;button.textContent=button.dataset.old||button.textContent;}
}
function showPublic(){ $("#public-view").hidden=false; $("#app-view").hidden=true; $("#topbar").hidden=false; }
function showApp(){ $("#public-view").hidden=true; $("#app-view").hidden=false; $("#topbar").hidden=true; }
function openModal(mode){
  const register=mode==="register";
  $("#modal-title").textContent=register?"Crear cuenta":"Iniciar sesión";
  $("#modal-copy").textContent=register?"Regístrate gratis. Tu solicitud de acceso como colaborador será revisada por INO Admin.":"Accede a tu cuenta de INO strategies.";
  $("#auth-name-wrap").hidden=!register;
  $("#auth-submit").textContent=register?"Crear cuenta":"Entrar";
  $("#auth-mode").value=mode;
  $("#auth-form").hidden=false; $("#reset-form").hidden=true; $("#modal").hidden=false;
  clearNotice();
}
function closeModal(){$("#modal").hidden=true;clearNotice();}
window.openLogin=()=>openModal("login");
window.openRegister=()=>openModal("register");
window.closeModal=closeModal;

$("#auth-form").addEventListener("submit",async e=>{
  e.preventDefault(); clearNotice();
  const btn=$("#auth-submit"), mode=$("#auth-mode").value;
  const email=$("#auth-email").value.trim(), password=$("#auth-password").value;
  setBusy(btn,true);
  try{
    if(mode==="register"){
      const full_name=$("#auth-name").value.trim();
      if(!full_name) throw new Error("Escribe tu nombre completo.");
      const {data,error}=await supabase.auth.signUp({
        email,password,options:{data:{full_name},emailRedirectTo:location.origin+"/"}
      });
      if(error)throw error;
      if(data.session){closeModal();await loadAuthenticated(data.session.user);}
      else notice("Cuenta creada. Revisa tu correo y confirma la dirección para activar el acceso. Tu solicitud quedará pendiente de aprobación.");
    }else{
      const {data,error}=await supabase.auth.signInWithPassword({email,password});
      if(error)throw error;
      closeModal(); await loadAuthenticated(data.user);
    }
  }catch(err){notice(err.message||"No se pudo completar la operación.","error");}
  finally{setBusy(btn,false);}
});
$("#forgot-link").addEventListener("click",()=>{$("#auth-form").hidden=true;$("#reset-form").hidden=false;$("#reset-email").value=$("#auth-email").value;});
$("#reset-form").addEventListener("submit",async e=>{
  e.preventDefault();const btn=$("#reset-submit");setBusy(btn,true);
  try{
    const {error}=await supabase.auth.resetPasswordForEmail($("#reset-email").value.trim(),{redirectTo:location.origin+"/"});
    if(error)throw error;
    notice("Te enviamos un enlace para restablecer tu contraseña. Revisa tu correo.");
  }catch(err){notice(err.message||"No se pudo enviar el enlace.","error");}
  finally{setBusy(btn,false);}
});
$("#modal").addEventListener("click",e=>{if(e.target.id==="modal")closeModal();});

async function loadAuthenticated(user){
  currentUser=user;
  const {data:roleRow}=await supabase.from("user_roles").select("role").eq("user_id",user.id).maybeSingle();
  currentRole=roleRow?.role||null;
  if(currentRole==="admin"){showApp();renderAdminShell();await renderAdminDashboard();return;}
  const {data:status,error}=await supabase.rpc("ino_ensure_my_access");
  if(error){showPublic();notice("No se pudo consultar el estado de tu solicitud. Contacta a INO Admin.","error");return;}
  currentStatus=status;
  if(currentStatus==="approved" && currentRole==="collaborator"){
    showApp();renderCollaboratorShell();await renderCollaboratorDashboard();
  }else{
    showPublic();$("#topbar").hidden=false;
    $("#public-view").innerHTML=`<section class="status-wrap"><div class="status-card"><span class="eyebrow">CUENTA INO STRATEGIES</span><h1>Solicitud recibida</h1><p>Tu cuenta está activa, pero el acceso al panel de colaboradores requiere aprobación de INO Admin.</p><p class="status-value">Estado: <strong>${esc(currentStatus||"pending")}</strong></p><button class="secondary" id="status-refresh">Actualizar estado</button><button class="ghost-dark" id="status-logout">Cerrar sesión</button></div></section>`;
    $("#status-refresh").onclick=()=>loadAuthenticated(user);
    $("#status-logout").onclick=logout;
  }
}
async function logout(){await supabase.auth.signOut();currentUser=null;currentRole=null;currentStatus=null;currentConversation=null;showPublic();location.reload();}
window.logout=logout;

function renderCollaboratorShell(){
  showApp();
  $("#side-brand-sub").textContent="COLABORADOR";
  $("#nav").innerHTML=`
    <button class="navbtn active" data-page="dashboard">▦ Resumen</button>
    <button class="navbtn" data-page="messages">✉ Mensajería</button>
    <button class="navbtn" data-page="profile">⚙ Mi perfil</button>`;
  $("#nav").querySelectorAll("button").forEach(b=>b.onclick=()=>{document.querySelectorAll(".navbtn").forEach(x=>x.classList.remove("active"));b.classList.add("active");if(b.dataset.page==="messages")renderUserMessages();if(b.dataset.page==="profile")renderProfile();if(b.dataset.page==="dashboard")renderCollaboratorDashboard();});
  $("#logout-btn").onclick=logout;
}
function renderAdminShell(){
  showApp();
  $("#side-brand-sub").textContent="ADMINISTRACIÓN";
  $("#nav").innerHTML=`
    <button class="navbtn active" data-page="admin-home">▦ Resumen</button>
    <button class="navbtn" data-page="approvals">✓ Solicitudes</button>
    <button class="navbtn" data-page="admin-messages">✉ Mensajes</button>`;
  $("#nav").querySelectorAll("button").forEach(b=>b.onclick=()=>{
    document.querySelectorAll(".navbtn").forEach(x=>x.classList.remove("active"));b.classList.add("active");
    if(b.dataset.page==="admin-home")renderAdminDashboard();
    if(b.dataset.page==="approvals")renderApprovals();
    if(b.dataset.page==="admin-messages")renderAdminMessages();
  });
  $("#logout-btn").onclick=logout;
}
function page(title,html){$("#page-title").textContent=title;$("#page-content").innerHTML=html;}
async function renderCollaboratorDashboard(){
  page("Resumen de actividad",`
    <div class="stats"><div class="stat"><small>Estado de cuenta</small><strong class="stat-word">Aprobada</strong></div><div class="stat"><small>Ventas registradas</small><strong>—</strong></div><div class="stat"><small>Comisiones</small><strong>—</strong></div><div class="stat"><small>Mensajes</small><strong>INO</strong></div></div>
    <div class="panel"><h3>Bienvenido a INO strategies</h3><p class="muted">Tu acceso de colaborador está habilitado. Las estadísticas comerciales se activarán cuando se implemente el módulo de ventas.</p></div>
    <div class="panel"><h3>Comunicación con INO Admin</h3><p class="muted">Utiliza la mensajería privada para comunicarte directamente con administración.</p><button class="primary" id="go-messages">Abrir mensajería</button></div>`);
  $("#go-messages").onclick=()=>{document.querySelector('[data-page="messages"]').click();};
}
async function renderProfile(){
  const {data}=await supabase.from("profiles").select("full_name,email").eq("id",currentUser.id).maybeSingle();
  page("Mi perfil",`<div class="panel"><h3>Información de cuenta</h3><div class="field"><label>Nombre</label><input value="${esc(data?.full_name||currentUser.user_metadata?.full_name||"")}" disabled></div><div class="field"><label>Correo electrónico</label><input value="${esc(data?.email||currentUser.email||"")}" disabled></div><div class="field"><label>Estado</label><input value="Colaborador aprobado" disabled></div></div>`);
}
async function getMyConversation(){
  const {data,error}=await supabase.rpc("ino_get_or_create_my_conversation");
  if(error)throw error;currentConversation=data;return data;
}
async function renderUserMessages(){
  page("Mensajería privada",'<div class="panel"><h3>Conversación con INO Admin</h3><div id="message-list" class="message-list">Cargando conversación…</div><form id="send-message-form" class="send-row"><textarea id="message-body" maxlength="5000" required placeholder="Escribe tu mensaje…"></textarea><button class="primary">Enviar</button></form></div>');
  try{
    const cid=await getMyConversation();
    await loadMessages(cid,"user");
    $("#send-message-form").onsubmit=async e=>{e.preventDefault();await sendMessage(cid,$("#message-body").value,"user");};
  }catch(err){$("#message-list").textContent=err.message;}
}
async function loadMessages(cid,mode){
  const {data,error}=await supabase.from("messages").select("id,sender_id,body,created_at,read_at").eq("conversation_id",cid).order("created_at",{ascending:true});
  if(error)throw error;
  $("#message-list").innerHTML=(data||[]).map(m=>`<div class="message ${m.sender_id===currentUser.id?"mine":"theirs"}"><p>${esc(m.body)}</p><small>${new Date(m.created_at).toLocaleString()} ${m.sender_id===currentUser.id?(mode==="admin"?"· Tú":"· Tú"):(mode==="admin"?"· Colaborador":"· INO Admin")}</small></div>`).join("")||'<p class="muted">Aún no hay mensajes. Puedes escribir a INO Admin.</p>';
  const unread=(data||[]).filter(m=>m.sender_id!==currentUser.id&&!m.read_at).map(m=>m.id);
  if(unread.length) await supabase.from("messages").update({read_at:new Date().toISOString()}).in("id",unread);
  $("#message-list").scrollTop=$("#message-list").scrollHeight;
}
async function sendMessage(cid,body,mode){
  const clean=body.trim();if(!clean)return;
  const btn=$("#send-message-form button");setBusy(btn,true,"Enviando…");
  try{
    const {error}=await supabase.from("messages").insert({conversation_id:cid,sender_id:currentUser.id,body:clean});
    if(error)throw error;
    $("#message-body").value="";
    if(mode==="user")await loadMessages(cid,"user");else await loadAdminConversation(cid);
  }catch(err){notice(err.message||"No se pudo enviar el mensaje.","error");}
  finally{setBusy(btn,false);}
}
async function renderAdminDashboard(){
  const [{count:users},{count:pending},{count:conversations}] = await Promise.all([
    supabase.from("profiles").select("*",{count:"exact",head:true}),
    supabase.from("collaborator_access").select("*",{count:"exact",head:true}).eq("status","pending"),
    supabase.from("conversations").select("*",{count:"exact",head:true})
  ]);
  page("Panel de administración",`
    <div class="stats"><div class="stat"><small>Cuentas registradas</small><strong>${users??"—"}</strong></div><div class="stat"><small>Solicitudes pendientes</small><strong>${pending??"—"}</strong></div><div class="stat"><small>Conversaciones</small><strong>${conversations??"—"}</strong></div><div class="stat"><small>Sesión</small><strong class="stat-word">Admin</strong></div></div>
    <div class="panel"><h3>Administración INO</h3><p class="muted">Desde aquí puedes aprobar colaboradores y responder sus conversaciones privadas.</p><div class="button-row"><button class="primary" id="admin-approvals">Revisar solicitudes</button><button class="secondary" id="admin-inbox">Abrir mensajería</button></div></div>`);
  $("#admin-approvals").onclick=()=>document.querySelector('[data-page="approvals"]').click();
  $("#admin-inbox").onclick=()=>document.querySelector('[data-page="admin-messages"]').click();
}
async function renderApprovals(){
  page("Solicitudes de colaboradores",'<div class="panel"><div id="approval-list">Cargando solicitudes…</div></div>');
  const [{data:access,error:aErr},{data:profiles,error:pErr}]=await Promise.all([
    supabase.from("collaborator_access").select("user_id,status,created_at,reviewed_at").order("created_at",{ascending:false}),
    supabase.from("profiles").select("id,full_name,email")
  ]);
  if(aErr||pErr){$("#approval-list").textContent=(aErr||pErr).message;return;}
  const map=new Map((profiles||[]).map(p=>[p.id,p]));
  $("#approval-list").innerHTML=(access||[]).map(a=>{
    const p=map.get(a.user_id)||{};
    return `<div class="approval-row"><div><strong>${esc(p.full_name||"Usuario")}</strong><p class="muted">${esc(p.email||a.user_id)}</p><span class="state state-${esc(a.status)}">${esc(a.status)}</span></div><div class="button-row">${a.status!=="approved"?`<button class="primary small" data-approve="${a.user_id}">Aprobar</button>`:""}${a.status!=="rejected"?`<button class="secondary small" data-reject="${a.user_id}">Rechazar</button>`:""}${a.status==="suspended"?`<button class="secondary small" data-approve="${a.user_id}">Reactivar</button>`:""}</div></div>`;
  }).join("")||'<p class="muted">No hay solicitudes registradas.</p>';
  $("#approval-list").querySelectorAll("[data-approve]").forEach(b=>b.onclick=()=>reviewAccess(b.dataset.approve,"approved"));
  $("#approval-list").querySelectorAll("[data-reject]").forEach(b=>b.onclick=()=>reviewAccess(b.dataset.reject,"rejected"));
}
async function reviewAccess(userId,status){
  const {error}=await supabase.from("collaborator_access").update({status,reviewed_by:currentUser.id,reviewed_at:new Date().toISOString()}).eq("user_id",userId);
  if(error){notice(error.message,"error");return;}
  if(status==="approved"){
    const {error:roleError}=await supabase.from("user_roles").upsert({user_id:userId,role:"collaborator",assigned_by:currentUser.id});
    if(roleError){notice("Estado aprobado, pero no se pudo asignar el rol: "+roleError.message,"error");return;}
  }else{
    await supabase.from("user_roles").delete().eq("user_id",userId).eq("role","collaborator");
  }
  notice(status==="approved"?"Colaborador aprobado.":"Solicitud rechazada.","success");
  await renderApprovals();
}
async function renderAdminMessages(){
  page("Mensajería de colaboradores",'<div class="inbox-layout"><div class="panel"><h3>Conversaciones</h3><div id="conversation-list">Cargando…</div></div><div class="panel"><h3 id="conversation-heading">Selecciona una conversación</h3><div id="admin-message-area" class="message-list">Las conversaciones aparecerán aquí.</div></div></div>');
  const {data:convs,error}=await supabase.from("conversations").select("id,user_id,updated_at").order("updated_at",{ascending:false});
  if(error){$("#conversation-list").textContent=error.message;return;}
  const ids=(convs||[]).map(c=>c.user_id);
  const conversationIds=(convs||[]).map(c=>c.id);
  const {data:unreadRows}=conversationIds.length?await supabase.from("messages").select("conversation_id").in("conversation_id",conversationIds).is("read_at",null).neq("sender_id",currentUser.id):{data:[]};
  const unreadCounts=new Map();(unreadRows||[]).forEach(m=>unreadCounts.set(m.conversation_id,(unreadCounts.get(m.conversation_id)||0)+1));
  const {data:profiles}=ids.length?await supabase.from("profiles").select("id,full_name,email").in("id",ids):{data:[]};
  const map=new Map((profiles||[]).map(p=>[p.id,p]));
  $("#conversation-list").innerHTML=(convs||[]).map(c=>{const p=map.get(c.user_id)||{};return `<button class="conversation-item" data-cid="${c.id}"><strong>${esc(p.full_name||"Usuario")} ${unreadCounts.get(c.id)?`<span class="unread">${unreadCounts.get(c.id)} nuevo(s)</span>`:""}</strong><small>${esc(p.email||c.user_id)}</small></button>`;}).join("")||'<p class="muted">Aún no hay conversaciones. Se crearán cuando los usuarios abran mensajería.</p>';
  $("#conversation-list").querySelectorAll("[data-cid]").forEach(b=>b.onclick=()=>{activeAdminConversation=b.dataset.cid;const c=convs.find(x=>x.id===activeAdminConversation);const p=map.get(c.user_id)||{};$("#conversation-heading").textContent=p.full_name||p.email||"Conversación";loadAdminConversation(activeAdminConversation);});
}
async function loadAdminConversation(cid){
  $("#admin-message-area").innerHTML='<div id="message-list" class="message-list">Cargando mensajes…</div><form id="send-message-form" class="send-row"><textarea id="message-body" maxlength="5000" required placeholder="Responder al colaborador…"></textarea><button class="primary">Enviar</button></form>';
  await loadMessages(cid,"admin");
  $("#send-message-form").onsubmit=async e=>{e.preventDefault();await sendMessage(cid,$("#message-body").value,"admin");};
}

supabase.auth.onAuthStateChange((event,session)=>{
  if(event==="PASSWORD_RECOVERY"){
    showPublic();
    $("#modal").hidden=false;
    $("#modal-title").textContent="Nueva contraseña";
    $("#modal-copy").textContent="Elige una contraseña nueva para tu cuenta.";
    $("#auth-form").hidden=true;$("#reset-form").hidden=true;
    $("#recovery-form").hidden=false;
  }else if(session&&!currentUser){setTimeout(()=>loadAuthenticated(session.user),0);}
});
$("#recovery-form").addEventListener("submit",async e=>{
  e.preventDefault();const pass=$("#new-password").value;
  if(pass.length<8){notice("La contraseña debe tener al menos 8 caracteres.","error");return;}
  const {error}=await supabase.auth.updateUser({password:pass});
  if(error){notice(error.message,"error");return;}
  $("#recovery-form").hidden=true;notice("Contraseña actualizada. Ya puedes iniciar sesión.","success");
});
(async()=>{
  $("#year").textContent=new Date().getFullYear();
  const {data:{session}}=await supabase.auth.getSession();
  if(session)await loadAuthenticated(session.user);
})();
