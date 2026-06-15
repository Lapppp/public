// Base URL for API — auto-detect:
//   • Page served via HTTP/HTTPS (localhost:3456, Cloudflare tunnel, any reverse proxy): use SAME ORIGIN (empty string → relative URL).
//     This means API calls go to whichever host served the page, so the tunnel forwards them back to the local MCP server.
//   • Page opened as file:// (rare — saved HTML): fall back to absolute http://localhost:3456 so it can still reach the local server.
var B = (window.location.protocol === 'file:') ? 'http://localhost:3456' : '';
// TAB SWITCHING — Listing Images / Custom Image / Bulk file
document.querySelectorAll('.tab-btn').forEach(function(btn){
  btn.onclick=function(){
    document.querySelectorAll('.tab-btn').forEach(function(b){b.classList.remove('active')});
    document.querySelectorAll('.tc').forEach(function(c){c.classList.remove('active')});
    btn.classList.add('active');
    document.getElementById('t-'+btn.dataset.t).classList.add('active');
    if(btn.dataset.t==='images'){loadImageConfig();try{renderApiUsage()}catch(e){}}
    // Auto-save image config when leaving Listing Images tab
    if(btn.dataset.t!=='images'&&document.getElementById('cfgOpenaiKey')&&document.getElementById('cfgOpenaiKey').value){saveImageConfig()}
  };
});
function switchTab(name){
  document.querySelectorAll('.tab-btn').forEach(function(b){b.classList.remove('active');if(b.dataset.t===name)b.classList.add('active')});
  document.querySelectorAll('.tc').forEach(function(c){c.classList.remove('active')});
  document.getElementById('t-'+name).classList.add('active');
  if(name==='images'){loadImageConfig();try{renderApiUsage()}catch(e){}}
}

// ═══════════════════════════════════════════════════════════════
// LISTING IMAGES — Config & Model Management
// ═══════════════════════════════════════════════════════════════

var _imgConfigLoaded=false;
var IMG_CONFIG_KEY='uyenuyenla_img_config';

// ============ API USAGE / COST TRACKING ============
var API_USAGE_KEY='uyenuyenla_api_usage';
// Price per 1 image (USD) — approximate, adjust when vendors update pricing
var IMAGE_PRICE={
  'seedream-5-0-260128':0.05,
  'seedream-4-5-251128':0.045,
  'seedream-4-0-250828':0.035,
  'gemini-3.1-flash-image-preview':0.039,
  'gemini-3-pro-image-preview':0.134,
  'gemini-2.5-flash-image':0.039,
  'imagen-4.0-ultra-generate-001':0.06,
  'imagen-4.0-generate-001':0.04,
  'imagen-4.0-fast-generate-001':0.02,
  'gpt-image-2':0.04,
  'gpt-image-2-v98':0.04,
  'gpt-image-1.5':0.04,
  'gpt-image-1':0.04,
  'gpt-image-1-mini':0.02,
  'dall-e-3':0.04
};
// Price per 1M tokens (USD) — { in: input price, out: output price }
var TEXT_PRICE={
  'gpt-5.4':{in:1.25,out:10},'gpt-5.4-mini':{in:0.25,out:2},'gpt-5.4-nano':{in:0.05,out:0.4},
  'gpt-5.2':{in:1.25,out:10},'gpt-5.1':{in:1.25,out:10},'gpt-5':{in:1.25,out:10},'gpt-5-mini':{in:0.25,out:2},
  'gpt-4.1':{in:2,out:8},'gpt-4.1-mini':{in:0.4,out:1.6},'gpt-4.1-nano':{in:0.1,out:0.4},
  'gpt-4o':{in:2.5,out:10},'gpt-4o-mini':{in:0.15,out:0.6},
  'o3':{in:2,out:8},'o3-mini':{in:1.1,out:4.4},'o4-mini':{in:1.1,out:4.4},
  'gemini-3.1-pro-preview':{in:1.25,out:10},'gemini-3-flash-preview':{in:0.3,out:2.5},'gemini-3.1-flash-lite-preview':{in:0.1,out:0.4},
  'gemini-2.5-pro':{in:1.25,out:10},'gemini-2.5-flash':{in:0.3,out:2.5},'gemini-2.5-flash-lite':{in:0.1,out:0.4}
};
function _trackApiUsage(rec){
  if(!rec||!rec.model)return;
  rec.ts=Date.now();
  rec.provider=/^(gpt|dall|o\d)/.test(rec.model)?'openai':'google';
  try{
    var arr=JSON.parse(localStorage.getItem(API_USAGE_KEY)||'[]');
    arr.push(rec);
    if(arr.length>5000)arr=arr.slice(-5000);
    localStorage.setItem(API_USAGE_KEY,JSON.stringify(arr));
  }catch(e){}
  // Refresh UI if panel is open
  if(document.getElementById('apiUsageTotal')){try{renderApiUsage()}catch(e){}}
}
function _imageCost(model,n){var p=IMAGE_PRICE[model];return p?p*(n||1):0.04*(n||1)}
function _textCost(model,inTok,outTok){
  var p=TEXT_PRICE[model];if(!p)return 0;
  return (inTok||0)/1e6*p.in+(outTok||0)/1e6*p.out;
}
function _estimateTokens(s){return Math.ceil((s||'').length/4)}

function renderApiUsage(){
  var el=document.getElementById('apiUsagePanel');
  if(!el)return;
  var arr=[];try{arr=JSON.parse(localStorage.getItem(API_USAGE_KEY)||'[]')}catch(e){}
  var now=Date.now(), dayAgo=now-86400000, weekAgo=now-604800000;
  var agg={total:0,today:0,week:0,images:0,text:0,imgCount:0,textCount:0,byModel:{},byProvider:{openai:0,google:0}};
  arr.forEach(function(r){
    var c=Number(r.cost)||0;
    agg.total+=c;
    if(r.ts>=dayAgo)agg.today+=c;
    if(r.ts>=weekAgo)agg.week+=c;
    if(r.kind==='image'){agg.images+=c;agg.imgCount+=(r.n||1)}
    else if(r.kind==='text'){agg.text+=c;agg.textCount++}
    agg.byProvider[r.provider||'google']=(agg.byProvider[r.provider||'google']||0)+c;
    agg.byModel[r.model]=(agg.byModel[r.model]||0)+c;
  });
  var fmt=function(v){return '$'+(v<1?v.toFixed(4):v.toFixed(2))};
  var topModels=Object.keys(agg.byModel).sort(function(a,b){return agg.byModel[b]-agg.byModel[a]}).slice(0,8);
  var modelRows=topModels.map(function(m){return '<tr><td style="padding:3px 6px;color:#e2e8f0">'+m+'</td><td style="padding:3px 6px;text-align:right;color:#86efac;font-family:Fira Code,monospace">'+fmt(agg.byModel[m])+'</td></tr>'}).join('');
  el.innerHTML=''
    +'<div style="display:grid;grid-template-columns:repeat(3,1fr);gap:8px;margin-bottom:10px">'
      +'<div style="background:#0f172a;border:1px solid #334155;border-radius:6px;padding:8px"><div style="font-size:9px;color:#64748b;text-transform:uppercase;letter-spacing:.5px">TOTAL</div><div id="apiUsageTotal" style="font-size:18px;font-weight:700;color:#fbbf24;font-family:Fira Code,monospace">'+fmt(agg.total)+'</div></div>'
      +'<div style="background:#0f172a;border:1px solid #334155;border-radius:6px;padding:8px"><div style="font-size:9px;color:#64748b;text-transform:uppercase;letter-spacing:.5px">LAST 24H</div><div style="font-size:18px;font-weight:700;color:#a78bfa;font-family:Fira Code,monospace">'+fmt(agg.today)+'</div></div>'
      +'<div style="background:#0f172a;border:1px solid #334155;border-radius:6px;padding:8px"><div style="font-size:9px;color:#64748b;text-transform:uppercase;letter-spacing:.5px">LAST 7D</div><div style="font-size:18px;font-weight:700;color:#86efac;font-family:Fira Code,monospace">'+fmt(agg.week)+'</div></div>'
    +'</div>'
    +'<div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-bottom:10px">'
      +'<div style="background:#0f172a;border:1px solid #334155;border-radius:6px;padding:8px"><div style="font-size:9px;color:#64748b">Images ('+agg.imgCount+' calls)</div><div style="font-size:13px;color:#e2e8f0;font-family:Fira Code,monospace">'+fmt(agg.images)+'</div></div>'
      +'<div style="background:#0f172a;border:1px solid #334155;border-radius:6px;padding:8px"><div style="font-size:9px;color:#64748b">Text ('+agg.textCount+' calls)</div><div style="font-size:13px;color:#e2e8f0;font-family:Fira Code,monospace">'+fmt(agg.text)+'</div></div>'
    +'</div>'
    +'<div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-bottom:10px">'
      +'<div style="background:#0f172a;border:1px solid #334155;border-radius:6px;padding:8px"><div style="font-size:9px;color:#64748b">OpenAI</div><div style="font-size:13px;color:#e2e8f0;font-family:Fira Code,monospace">'+fmt(agg.byProvider.openai||0)+'</div></div>'
      +'<div style="background:#0f172a;border:1px solid #334155;border-radius:6px;padding:8px"><div style="font-size:9px;color:#64748b">Google</div><div style="font-size:13px;color:#e2e8f0;font-family:Fira Code,monospace">'+fmt(agg.byProvider.google||0)+'</div></div>'
    +'</div>'
    +(modelRows?'<table style="width:100%;font-size:10px;border-collapse:collapse;background:#0f172a;border-radius:6px;overflow:hidden"><thead><tr style="background:#1e293b"><th style="padding:4px 6px;text-align:left;color:#94a3b8">Model</th><th style="padding:4px 6px;text-align:right;color:#94a3b8">Cost</th></tr></thead><tbody>'+modelRows+'</tbody></table>':'<div style="color:#64748b;font-size:10px;padding:12px;text-align:center">No API calls tracked yet.</div>')
    +'<div style="margin-top:10px;display:flex;gap:6px;align-items:center">'
      +'<button onclick="resetApiUsage()" style="background:#ef444420;color:#fca5a5;border:1px solid #ef444460;padding:4px 10px;border-radius:4px;font-size:10px;cursor:pointer">Reset tracker</button>'
      +'<span style="font-size:9px;color:#64748b">Tracked locally ('+arr.length+' calls)</span>'
    +'</div>';
}

function resetApiUsage(){
  if(!confirm('Clear all tracked API usage? (This does NOT refund anything — just resets the local counter.)'))return;
  try{localStorage.removeItem(API_USAGE_KEY)}catch(e){}
  renderApiUsage();
}
// ============ END API USAGE TRACKING ============
var WF_TYPE_KEY='uyenuyenla_product_type';
// Workspace = which product-type this browser tab is pinned to. Read from URL ?ws=POD|FBA so two
// browser tabs can run POD and FBA workflows in parallel without state collision (in-memory state
// is naturally per-tab; only the product-type lock is what we need to scope per-tab).
var WF_WORKSPACE=(function(){
  try{
    var url=new URL(window.location.href);
    var ws=(url.searchParams.get('ws')||url.searchParams.get('workspace')||'').toLowerCase();
    if(ws==='pod'||ws==='fba')return ws;
    // Fallback to last-saved type (legacy behavior for users without URL param)
    return localStorage.getItem(WF_TYPE_KEY)||'pod';
  }catch(e){return 'pod'}
})();
var _wfProductType=WF_WORKSPACE;
// Reflect workspace in document title so POD-tab vs FBA-tab is recognizable in the browser tab strip
try{
  if(WF_WORKSPACE==='pod'||WF_WORKSPACE==='fba'){
    document.title='['+WF_WORKSPACE.toUpperCase()+'] '+document.title.replace(/^\[(POD|FBA)\]\s*/,'');
  }
}catch(e){}
var _wfCompetitorMainImage=null;
var _wfRawReviews=null;        // raw review array from scraper
var _wfReviewInsights=null;    // GPT-summarized insights object

function _wfDisplayRawReviews(reviews, overallRating, totalReviews){
  var bar=document.getElementById('wfReviewInsightsBar');
  var list=document.getElementById('wfRawReviewsList');
  var countEl=document.getElementById('wfReviewCount');
  if(!bar||!list)return;
  bar.style.display='block';
  var summary=reviews.length+' reviews scraped';
  if(overallRating)summary+=' • Overall '+overallRating;
  if(totalReviews)summary+=' • '+totalReviews;
  if(countEl)countEl.textContent=summary;
  var html='';
  reviews.slice(0,15).forEach(function(r){
    html+='<div style="border-left:3px solid #fbbf24;padding:5px 8px;margin-bottom:5px;background:#1e293b;border-radius:0 4px 4px 0;font-size:10px">';
    html+='<div style="color:#fbbf24;font-weight:600">★ '+(r.rating||'?')+(r.verified?' ✓verified':'')+'  —  '+_escAttr(r.title||'')+'</div>';
    html+='<div style="color:#cbd5e1;margin-top:3px;line-height:1.4">'+_escAttr((r.body||'').substring(0,300))+((r.body||'').length>300?'...':'')+'</div>';
    if(r.helpful)html+='<div style="font-size:9px;color:#64748b;margin-top:2px">'+_escAttr(r.helpful)+'</div>';
    html+='</div>';
  });
  list.innerHTML=html;
}
function _escAttr(s){return String(s||'').replace(/[<>&"']/g,function(c){return{'<':'&lt;','>':'&gt;','&':'&amp;','"':'&quot;',"'":'&#39;'}[c]})}

function wfSummarizeReviews(){
  if(!_wfRawReviews||!_wfRawReviews.length){
    var st=document.getElementById('wfReviewSummaryStatus');
    if(st)st.innerHTML='<span style="color:#fca5a5">No reviews to summarize</span>';
    return;
  }
  var status=document.getElementById('wfReviewSummaryStatus');
  var btn=document.getElementById('btnWfSummarizeReviews');
  if(status)status.innerHTML='<span style="color:#fbbf24">Summarizing '+_wfRawReviews.length+' reviews...</span>';
  if(btn){btn.disabled=true;btn.style.opacity='0.6'}
  var reviewBlock=_wfRawReviews.map(function(r,i){
    return '['+(i+1)+' • '+(r.rating||'?')+'★'+(r.verified?' verified':'')+'] '+(r.title||'(no title)')+'\n'+(r.body||'').substring(0,800);
  }).join('\n\n---\n\n');
  var prompt='Below are top customer reviews from an Amazon listing for a product. Analyse them and output STRICT JSON only (no markdown fences, no commentary) with these exact keys.\n\n'
    +'🔒 LANGUAGE RULE (CRITICAL): ALL output values MUST BE IN ENGLISH ONLY. If any review text is in another language (Vietnamese, Spanish, Chinese, French, German, etc.), TRANSLATE the meaning/sentiment to natural fluent English before placing it in the JSON. Do NOT preserve the original language in the output. Even direct quotes from reviews must be paraphrased in English while keeping the original meaning. JSON KEYS are fixed English (already shown below); JSON VALUES must all be English too.\n\n'
    +'{\n'
    +'  "love":            [3-5 short phrases (3-7 words each) — what customers LOVE / PRAISE / repeat positively. ENGLISH ONLY],\n'
    +'  "worry":           [2-3 short phrases — common complaints, sizing/quality concerns, hesitations. ENGLISH ONLY],\n'
    +'  "use_cases":       [3-5 short phrases — specific occasions, gift recipients, life events, daily routines customers mention using it for. ENGLISH ONLY],\n'
    +'  "emotional_language": [5-8 evocative phrases or 2-5 word taglines paraphrasing customer feelings INTO ENGLISH — can be used as image headlines],\n'
    +'  "visual_cues":     [3-5 things customers mention about appearance/feel — color, size, texture, packaging, build quality. ENGLISH ONLY],\n'
    +'  "audience_hints":  [1-3 short hints about WHO is buying — age range, relationship, life-stage, gender, demographic clues. ENGLISH ONLY],\n'
    +'  "image_script_recommendations": [3-5 specific listing-image ideas DIRECTLY based on what customers describe — e.g. "show grandmother unwrapping personalized pillow with tears of joy" if reviews mention emotional grandma gift moments. ENGLISH ONLY]\n'
    +'}\n\nKeep every array short and concrete. Translate any non-English review content into clear English. JSON only.\n\n=== REVIEWS ===\n'+reviewBlock;
  _wfCallTextAPI(prompt,function(err,text){
    if(btn){btn.disabled=false;btn.style.opacity='1'}
    if(err){
      if(status)status.innerHTML='<span style="color:#fca5a5">Summary error: '+err+'</span>';
      return;
    }
    try{
      var m=String(text||'').match(/\{[\s\S]+\}/);
      _wfReviewInsights=JSON.parse(m?m[0]:text);
      _wfDisplayReviewSummary(_wfReviewInsights);
      if(status)status.innerHTML='<span style="color:#6ee7b7">✓ Insights ready — fed into B4 script gen</span>';
    }catch(e){
      if(status)status.innerHTML='<span style="color:#fca5a5">Parse error: '+e.message+'</span>';
    }
  });
}

function _wfDisplayReviewSummary(s){
  var panel=document.getElementById('wfReviewSummaryPanel');
  if(!panel||!s)return;
  panel.style.display='block';
  function sec(label,color,arr){
    if(!arr||!arr.length)return '';
    return '<div style="font-weight:600;color:'+color+';margin-top:6px;font-size:10px">'+label+'</div>'
      +'<div style="color:#cbd5e1;margin-top:2px;padding-left:8px">'+arr.map(function(x){return '• '+_escAttr(x)}).join('<br>')+'</div>';
  }
  var html='';
  html+=sec('💚 Customers love','#6ee7b7',s.love);
  html+=sec('⚠️ Common worries','#fca5a5',s.worry);
  html+=sec('🎁 Use cases / Occasions','#fbbf24',s.use_cases);
  html+=sec('💬 Customer language (image taglines)','#a78bfa',s.emotional_language);
  html+=sec('👁️ Visual cues','#22d3ee',s.visual_cues);
  html+=sec('👥 Audience','#60a5fa',s.audience_hints);
  html+=sec('📸 Image script ideas','#f472b6',s.image_script_recommendations);
  panel.innerHTML=html;
}

function _wfReviewInsightsBlock(){
  if(!_wfReviewInsights)return '';
  var s=_wfReviewInsights;
  var lines=['','=== CUSTOMER REVIEW INSIGHTS (real customer language scraped from competitor reviews — use these to inform image scripts. Quote/paraphrase customer phrasing in headlines, reflect their use-cases in scene composition) ==='];
  if(s.love&&s.love.length)            lines.push('CUSTOMERS LOVE:           '+s.love.join(' | '));
  if(s.worry&&s.worry.length)          lines.push('COMMON WORRIES:           '+s.worry.join(' | '));
  if(s.use_cases&&s.use_cases.length)  lines.push('USE CASES / OCCASIONS:    '+s.use_cases.join(' | '));
  if(s.emotional_language&&s.emotional_language.length)
                                        lines.push('CUSTOMER LANGUAGE:        '+s.emotional_language.join(' | '));
  if(s.visual_cues&&s.visual_cues.length)
                                        lines.push('VISUAL CUES:              '+s.visual_cues.join(' | '));
  if(s.audience_hints&&s.audience_hints.length)
                                        lines.push('AUDIENCE:                 '+s.audience_hints.join(' | '));
  if(s.image_script_recommendations&&s.image_script_recommendations.length)
                                        lines.push('IMAGE IDEAS FROM REVIEWS: '+s.image_script_recommendations.join(' | '));
  lines.push('=== USE these insights as supplementary inspiration when writing the 6 image scripts. Customer language > generic marketing speak. ===');
  return lines.join('\n');
}


// In-memory cache of the inactive workspace's state so user can switch POD↔FBA in the SAME tab
// without losing work. Cache is RAM-only (lost on reload) — persisting base64 images would blow
// localStorage quota. Each entry holds DOM input values + image data URIs + global state.
var _wfWorkspaceCache={pod:null,fba:null};

function _wfWorkspaceInputIds(){
  return ['wfCompetitorInfo','wfMyProductInfo','wfScriptInput',
    'wfPersonPromptA','wfPersonPromptB','wfProductPrompt',
    'wfPrompt_main','wfPrompt_usp','wfPrompt_ba','wfPrompt_comp','wfPrompt_feat','wfPrompt_detail','wfPrompt_guide',
    'wfAplusBasePrompt_0','wfAplusBasePrompt_1','wfAplusBasePrompt_2','wfAplusBasePrompt_3','wfAplusBasePrompt_4','wfAplusBasePrompt_5',
    'wfAplusBasePromptMob_0','wfAplusBasePromptMob_1','wfAplusBasePromptMob_2','wfAplusBasePromptMob_3','wfAplusBasePromptMob_4','wfAplusBasePromptMob_5',
    'wfOut_audience','wfOut_main','wfOut_usp','wfOut_ba','wfOut_comp','wfOut_feat','wfOut_detail','wfOut_guide'];
}

function _wfSnapshotWorkspace(){
  var s={inputs:{},state:{}};
  _wfWorkspaceInputIds().forEach(function(id){var el=document.getElementById(id);if(el)s.inputs[id]=el.value||'';});
  s.state={
    personA:_wfPersonADataUrl||null,
    personB:_wfPersonBDataUrl||null,
    product:_wfProductDataUrl||null,
    competitorMain:_wfCompetitorMainImage||null,
    generated:Object.assign({},_wfGeneratedImages||{}),
    aplus:{desk:((_wfAplusImages&&_wfAplusImages.desk)||[]).slice(),mob:((_wfAplusImages&&_wfAplusImages.mob)||[]).slice()},
    aplusImports:(_wfAplusImports||[null,null,null,null,null,null]).slice()
  };
  return s;
}

function _wfRestoreWorkspace(s){
  // s = snapshot or null. null = fresh empty workspace.
  var ids=_wfWorkspaceInputIds();
  ids.forEach(function(id){var el=document.getElementById(id);if(el)el.value=(s&&s.inputs&&s.inputs[id])||'';});
  _wfPersonADataUrl=s&&s.state&&s.state.personA||null;
  _wfPersonBDataUrl=s&&s.state&&s.state.personB||null;
  _wfProductDataUrl=s&&s.state&&s.state.product||null;
  _wfCompetitorMainImage=s&&s.state&&s.state.competitorMain||null;
  _wfGeneratedImages=(s&&s.state&&s.state.generated)?Object.assign({},s.state.generated):{};
  _wfAplusImages=(s&&s.state&&s.state.aplus)?{desk:s.state.aplus.desk.slice(),mob:s.state.aplus.mob.slice()}:{desk:[],mob:[]};
  _wfAplusImports=(s&&s.state&&s.state.aplusImports)?s.state.aplusImports.slice():[null,null,null,null,null,null];
  _wfRefreshImagePreviewsFromState();
}

function _wfRefreshImagePreviewsFromState(){
  // Person A / B / Product preview tiles
  [['wfPersonPreviewA','wfPersonPlaceholderA',_wfPersonADataUrl],
   ['wfPersonPreviewB','wfPersonPlaceholderB',_wfPersonBDataUrl],
   ['wfProductPreview','wfProductPlaceholder',_wfProductDataUrl]].forEach(function(tup){
    var prev=document.getElementById(tup[0]);
    var ph=document.getElementById(tup[1]);
    if(!prev)return;
    var existing=prev.querySelector('img');if(existing)existing.remove();
    if(tup[2]){
      if(ph)ph.style.display='none';
      var img=document.createElement('img');img.src=tup[2];
      img.style.cssText='width:100%;height:100%;object-fit:contain';prev.appendChild(img);
    }else{
      if(ph)ph.style.display='';
    }
  });
  // B5 generated tiles
  ['main','usp','ba','comp','feat','detail','guide'].forEach(function(k){
    var c=document.getElementById('wfImg_'+k);if(!c)return;
    if(_wfGeneratedImages[k]){
      c.innerHTML='<img src="'+_wfGeneratedImages[k]+'" style="width:100%;height:100%;object-fit:contain;border-radius:4px">';
    }else{
      c.innerHTML='';
    }
  });
  // A+ desktop / mobile tiles
  for(var i=0;i<6;i++){
    var d=document.getElementById('wfAplus_'+i+'_desk');
    var m=document.getElementById('wfAplus_'+i+'_mob');
    if(d){d.innerHTML=_wfAplusImages.desk[i]?('<img src="'+_wfAplusImages.desk[i]+'" style="width:100%;height:100%;object-fit:contain;border-radius:3px">'):'';}
    if(m){m.innerHTML=_wfAplusImages.mob[i]?('<img src="'+_wfAplusImages.mob[i]+'" style="width:100%;height:100%;object-fit:contain;border-radius:3px">'):'';}
  }
  // Refresh dependent UI
  try{if(typeof wfUpdateGallery==='function')wfUpdateGallery()}catch(e){}
  try{if(typeof wfUpdateB5Refs==='function')wfUpdateB5Refs()}catch(e){}
}

function switchProductType(type){
  if(type!=='pod'&&type!=='fba')return;
  // In-tab workspace switching: snapshot current workspace, restore the other.
  if(type!==_wfProductType){
    _wfWorkspaceCache[_wfProductType]=_wfSnapshotWorkspace();
    _wfRestoreWorkspace(_wfWorkspaceCache[type]); // null = fresh
  }
  _wfProductType=type;
  try{localStorage.setItem(WF_TYPE_KEY,type)}catch(e){}
  // Update document title prefix to reflect active workspace
  try{document.title='['+type.toUpperCase()+'] '+document.title.replace(/^\[(POD|FBA)\]\s*/,'');}catch(e){}
  // Update toggle button styles
  document.querySelectorAll('.wf-type-btn').forEach(function(b){
    if(b.dataset.type===type){
      b.style.background='#a78bfa';b.style.color='#0f172a';b.style.border='none';b.classList.add('active');
    }else{
      b.style.background='transparent';b.style.color='#64748b';b.style.border='1px solid #334155';b.classList.remove('active');
    }
  });
  // Always show B2 (both POD and FBA may use person; FBA = optional customer actor)
  var b2Btn=document.querySelector('.wf-step-btn[data-ws="wf-s2"]');
  if(b2Btn)b2Btn.style.display='';
  // Update hint
  var hint=document.getElementById('wfTypeHint');
  if(hint)hint.textContent=type==='fba'?'FBA: roles = Installer / User / Beneficiary (multiple faces possible)':'POD: roles = Gift Giver / Gift Receiver (2 different faces)';
  // Update B2 role labels based on product type
  var labelA=document.getElementById('wfPersonARoleLabel');
  var labelB=document.getElementById('wfPersonBRoleLabel');
  if(labelA)labelA.textContent=type==='fba'?'A — Main User / Installer':'A — Gift Receiver (primary)';
  if(labelB)labelB.textContent=type==='fba'?'B — Beneficiary / Bystander':'B — Gift Giver (secondary)';
  // Update person prompt placeholders
  var pa=document.getElementById('wfPersonPromptA');
  var pb=document.getElementById('wfPersonPromptB');
  if(pa)pa.placeholder=type==='fba'?'Describe the main user/installer — age, gender, ethnicity, expression, clothing, pose...':'Describe the gift receiver — age, gender, ethnicity, expression, clothing, pose...';
  if(pb)pb.placeholder=type==='fba'?'Describe a DIFFERENT beneficiary (family, customer, colleague) — age, gender, ethnicity...':'Describe a DIFFERENT gift giver (partner, friend, family) — age, gender, ethnicity...';
}

function switchImgSubTab(btn){
  // Auto-save config when leaving Config tab
  if(document.getElementById('cfgOpenaiKey'))saveImageConfig();
  document.querySelectorAll('.img-sub-btn').forEach(function(b){
    b.style.background='transparent';b.style.color='#64748b';
  });
  btn.style.background='#a78bfa';btn.style.color='#0f172a';
  document.querySelectorAll('.img-sc').forEach(function(c){c.style.display='none'});
  document.getElementById(btn.dataset.st).style.display='block';
}

function loadImageConfig(){
  if(_imgConfigLoaded)return;
  var saved=localStorage.getItem(IMG_CONFIG_KEY);
  if(saved){
    try{
      var cfg=JSON.parse(saved);
      if(cfg.openaiKey)document.getElementById('cfgOpenaiKey').value=cfg.openaiKey;
      if(cfg.geminiKey)document.getElementById('cfgGeminiKey').value=cfg.geminiKey;
      var akEl=document.getElementById('cfgArkKey');if(akEl&&cfg.arkKey)akEl.value=cfg.arkKey;
      var v9El=document.getElementById('cfgV98Key');if(v9El&&cfg.v98Key)v9El.value=cfg.v98Key;
      if(cfg.modelImageGen)document.getElementById('cfgModelImageGen').value=cfg.modelImageGen;
      if(cfg.modelTextGen)document.getElementById('cfgModelTextGen').value=cfg.modelTextGen;
      if(cfg.modelImageEdit)document.getElementById('cfgModelImageEdit').value=cfg.modelImageEdit;
      if(cfg.aspectRatio)document.getElementById('cfgAspectRatio').value=cfg.aspectRatio;
      if(cfg.numImages)document.getElementById('cfgNumImages').value=cfg.numImages;
      if(cfg.outputFormat)document.getElementById('cfgOutputFormat').value=cfg.outputFormat;
      if(cfg.resolution)document.getElementById('cfgResolution').value=cfg.resolution;
      var adEl=document.getElementById('cfgAplusDesktopOnly');
      if(adEl)adEl.checked=!!cfg.aplusDeskOnly;
      var acEl=document.getElementById('cfgAplusImageCount');
      if(acEl)acEl.value=String(cfg.aplusImageCount||6);
    }catch(e){}
  }
  _imgConfigLoaded=true;
  try{_wfApplyAplusImageCount()}catch(e){}
}

function saveImageConfig(){
  var cfg={
    openaiKey:document.getElementById('cfgOpenaiKey').value.trim(),
    geminiKey:document.getElementById('cfgGeminiKey').value.trim(),
    arkKey:(function(){var e=document.getElementById('cfgArkKey');return e?e.value.trim():''})(),
    v98Key:(function(){var e=document.getElementById('cfgV98Key');return e?e.value.trim():''})(),
    modelImageGen:document.getElementById('cfgModelImageGen').value,
    modelTextGen:document.getElementById('cfgModelTextGen').value,
    modelImageEdit:document.getElementById('cfgModelImageEdit').value,
    aspectRatio:document.getElementById('cfgAspectRatio').value,
    numImages:document.getElementById('cfgNumImages').value,
    outputFormat:document.getElementById('cfgOutputFormat').value,
    resolution:document.getElementById('cfgResolution').value,
    aplusDeskOnly:!!(document.getElementById('cfgAplusDesktopOnly')&&document.getElementById('cfgAplusDesktopOnly').checked),
    aplusImageCount:parseInt((document.getElementById('cfgAplusImageCount')&&document.getElementById('cfgAplusImageCount').value)||'6',10)||6
  };
  localStorage.setItem(IMG_CONFIG_KEY,JSON.stringify(cfg));
  var st=document.getElementById('cfgSaveStatus');
  st.textContent='Saved!';st.style.opacity='1';
  setTimeout(function(){st.style.opacity='0'},2000);
}

function getImageConfig(){
  // Read from localStorage first, then override with live DOM values if available
  var cfg={};
  var saved=localStorage.getItem(IMG_CONFIG_KEY);
  if(saved){try{cfg=JSON.parse(saved)}catch(e){}}
  // Override with live DOM values (always fresher than localStorage)
  var domMap={
    openaiKey:'cfgOpenaiKey', geminiKey:'cfgGeminiKey', arkKey:'cfgArkKey', v98Key:'cfgV98Key',
    modelImageGen:'cfgModelImageGen', modelTextGen:'cfgModelTextGen', modelImageEdit:'cfgModelImageEdit',
    aspectRatio:'cfgAspectRatio', numImages:'cfgNumImages', outputFormat:'cfgOutputFormat', resolution:'cfgResolution'
  };
  for(var k in domMap){
    var el=document.getElementById(domMap[k]);
    if(el&&el.value)cfg[k]=el.value.trim();
  }
  var adEl=document.getElementById('cfgAplusDesktopOnly');
  if(adEl)cfg.aplusDeskOnly=!!adEl.checked;
  var acEl=document.getElementById('cfgAplusImageCount');
  if(acEl)cfg.aplusImageCount=parseInt(acEl.value,10)||6;
  if(!cfg.aplusImageCount)cfg.aplusImageCount=6;
  return cfg;
}

function _wfAplusCount(){
  var cfg=getImageConfig();
  var n=parseInt(cfg.aplusImageCount,10)||6;
  if(n<5)n=5;if(n>WF_APLUS_B4_MAP.length)n=WF_APLUS_B4_MAP.length;
  return n;
}

function _wfApplyAplusImageCount(){
  var n=_wfAplusCount();
  // Show/hide A+ tiles beyond the configured count
  for(var i=0;i<WF_APLUS_B4_MAP.length;i++){
    var slot=document.getElementById('wfAplus_'+i+'_desk');
    if(!slot)continue;
    var card=slot.closest('.wf-img-card');
    if(card)card.style.display=(i<n)?'':'none';
  }
  // Persist via save (mirrors existing save flow)
  try{
    var saved=localStorage.getItem(IMG_CONFIG_KEY);
    var cfg=saved?JSON.parse(saved):{};
    cfg.aplusImageCount=n;
    localStorage.setItem(IMG_CONFIG_KEY,JSON.stringify(cfg));
  }catch(e){}
}

function wfToggleAplusImport(){
  var p=document.getElementById('wfAplusImportPanel');
  if(p)p.style.display=p.style.display==='none'?'block':'none';
}

function wfClearAplusImports(){
  if(typeof _wfAplusImports==='undefined')_wfAplusImports=[null,null,null,null,null,null];
  for(var i=0;i<_wfAplusImports.length;i++)_wfAplusImports[i]=null;
  var ta=document.getElementById('wfAplusImportText');if(ta)ta.value='';
  _wfRefreshAplusImportBadges();
  var st=document.getElementById('wfAplusImportStatus');
  if(st)st.innerHTML='<span style="color:#94a3b8">Cleared all imports.</span>';
}

function _wfRefreshAplusImportBadges(){
  if(typeof _wfAplusImports==='undefined')return;
  for(var i=0;i<WF_APLUS_B4_MAP.length;i++){
    var slot=document.getElementById('wfAplus_'+i+'_desk');
    if(!slot)continue;
    var card=slot.closest('.wf-img-card');
    if(!card)continue;
    var label=card.querySelector('span');
    if(!label)continue;
    var existing=card.querySelector('.wf-aplus-imported-badge');
    if(_wfAplusImports[i]){
      if(!existing){
        var b=document.createElement('span');
        b.className='wf-aplus-imported-badge';
        b.textContent='IMPORTED';
        b.title='User-imported script overrides B4 prompt + narrative for this image';
        b.style.cssText='background:#16a34a;color:#fff;font-size:8px;font-weight:700;padding:1px 5px;border-radius:3px;margin-left:6px;letter-spacing:.4px';
        label.appendChild(b);
      }
    }else if(existing){
      existing.remove();
    }
  }
}

function wfImportAplusScript(){
  var ta=document.getElementById('wfAplusImportText');
  var st=document.getElementById('wfAplusImportStatus');
  var raw=ta?ta.value:'';
  if(!raw||!raw.trim()){if(st)st.innerHTML='<span style="color:#fca5a5">Paste an A+ script first.</span>';return}
  if(typeof _wfAplusImports==='undefined')_wfAplusImports=[null,null,null,null,null,null];

  // Split by "Ảnh N" markers (Vietnamese) or "Image N" (English fallback). Tolerant of dash, dot, parens.
  var marker=/(?:^|\n)\s*(?:[\*\-•]\s*)?(?:\*\*\s*)?(?:Ảnh|Anh|Image|IMAGE)\s*[#:.\-]?\s*(\d+)/gi;
  var matches=[],m;
  while((m=marker.exec(raw))!==null){
    matches.push({idx:parseInt(m[1],10)-1, start:m.index+(m[0].match(/^\n/)?1:0), markerEnd:m.index+m[0].length});
  }
  if(!matches.length){
    if(st)st.innerHTML='<span style="color:#fca5a5">No "Ảnh 1/2/3..." or "Image 1/2/3..." markers found in the pasted text.</span>';
    return;
  }
  matches.sort(function(a,b){return a.start-b.start});
  var imported=0,skipped=[];
  for(var i=0;i<matches.length;i++){
    var slot=matches[i].idx;
    if(slot<0||slot>=WF_APLUS_B4_MAP.length){skipped.push(slot+1);continue}
    var end=(i+1<matches.length)?matches[i+1].start:raw.length;
    var body=raw.substring(matches[i].start,end).trim();
    _wfAplusImports[slot]=body;
    imported++;
  }
  _wfRefreshAplusImportBadges();
  if(st){
    var msg='<span style="color:#6ee7b7">Imported '+imported+' image script'+(imported===1?'':'s')+'.</span>';
    if(skipped.length)msg+=' <span style="color:#fbbf24">Skipped (out of range): '+skipped.join(', ')+'</span>';
    st.innerHTML=msg+' <span style="color:#64748b">— Imported text overrides B4 + narrative for those slots when you regenerate.</span>';
  }
}

function toggleKeyVis(inputId,btn){
  var inp=document.getElementById(inputId);
  if(inp.type==='password'){inp.type='text';btn.style.color='#a78bfa'}
  else{inp.type='password';btn.style.color='#94a3b8'}
}

function testApiKeys(){
  var btn=document.getElementById('btnTestApi');
  var res=document.getElementById('apiTestResult');
  var openaiKey=document.getElementById('cfgOpenaiKey').value.trim();
  var geminiKey=document.getElementById('cfgGeminiKey').value.trim();
  var arkKeyEl=document.getElementById('cfgArkKey');
  var arkKey=arkKeyEl?arkKeyEl.value.trim():'';
  var v98KeyEl=document.getElementById('cfgV98Key');
  var v98Key=v98KeyEl?v98KeyEl.value.trim():'';
  if(!openaiKey&&!geminiKey&&!arkKey&&!v98Key){
    res.innerHTML='<span style="color:#fca5a5">Enter at least one API key first</span>';
    return;
  }
  btn.disabled=true;btn.style.opacity='0.6';
  res.innerHTML='<span style="color:#94a3b8">Testing...</span>';
  var results=[];var pending=0;

  if(openaiKey){
    pending++;
    fetch('https://api.openai.com/v1/models',{headers:{'Authorization':'Bearer '+openaiKey}})
    .then(function(r){return r.json()})
    .then(function(d){
      if(d.data)results.push('<span style="color:#6ee7b7">OpenAI: Connected ('+d.data.length+' models)</span>');
      else results.push('<span style="color:#fca5a5">OpenAI: '+((d.error&&d.error.message)||'Invalid key')+'</span>');
    })
    .catch(function(e){results.push('<span style="color:#fca5a5">OpenAI: Network error</span>')})
    .finally(function(){pending--;if(!pending)showTestResults(results,btn,res)});
  }

  if(geminiKey){
    pending++;
    fetch('https://generativelanguage.googleapis.com/v1beta/models?key='+geminiKey)
    .then(function(r){return r.json()})
    .then(function(d){
      if(d.models)results.push('<span style="color:#6ee7b7">Gemini: Connected ('+d.models.length+' models)</span>');
      else results.push('<span style="color:#fca5a5">Gemini: '+((d.error&&d.error.message)||'Invalid key')+'</span>');
    })
    .catch(function(e){results.push('<span style="color:#fca5a5">Gemini: Network error</span>')})
    .finally(function(){pending--;if(!pending)showTestResults(results,btn,res)});
  }

  if(arkKey){
    pending++;
    // Lightweight test: tiny prompt, smallest size, fast model. Charges ~$0.035 per successful test.
    fetch(B+'/api/seedream_proxy',{
      method:'POST',
      headers:{'Content-Type':'application/json','Authorization':'Bearer '+arkKey},
      body:JSON.stringify({model:'seedream-4-0-250828',prompt:'test',size:'1K',response_format:'url',watermark:false})
    })
    .then(function(r){return r.json().then(function(d){return{status:r.status,d:d}})})
    .then(function(o){
      if(o.status===200&&o.d.data)results.push('<span style="color:#6ee7b7">BytePlus ARK: Connected (Seedream)</span>');
      else if(o.status===401||o.status===403)results.push('<span style="color:#fca5a5">BytePlus ARK: Invalid key</span>');
      else results.push('<span style="color:#fca5a5">BytePlus ARK: '+((o.d.error&&o.d.error.message)||'HTTP '+o.status)+'</span>');
    })
    .catch(function(e){results.push('<span style="color:#fca5a5">BytePlus ARK: Network error</span>')})
    .finally(function(){pending--;if(!pending)showTestResults(results,btn,res)});
  }

  if(v98Key){
    pending++;
    // Lightweight test via /v1/models through the local proxy (no image charge)
    fetch(B+'/api/v98_proxy?path=models',{headers:{'Authorization':'Bearer '+v98Key}})
    .then(function(r){return r.json().then(function(d){return{status:r.status,d:d}})})
    .then(function(o){
      if(o.status===200&&o.d.data)results.push('<span style="color:#6ee7b7">v98store: Connected ('+o.d.data.length+' models)</span>');
      else if(o.status===401||o.status===403)results.push('<span style="color:#fca5a5">v98store: Invalid key</span>');
      else results.push('<span style="color:#fca5a5">v98store: '+((o.d.error&&o.d.error.message)||'HTTP '+o.status)+'</span>');
    })
    .catch(function(e){results.push('<span style="color:#fca5a5">v98store: Network error</span>')})
    .finally(function(){pending--;if(!pending)showTestResults(results,btn,res)});
  }
}

function showTestResults(results,btn,res){
  res.innerHTML=results.join('<br>');
  btn.disabled=false;btn.style.opacity='1';
  // Auto-save config after test (keys are confirmed working)
  saveImageConfig();
}

// ═══════════════════════════════════════════════════════════════
// LISTING IMAGES — Workflow Logic
// ═══════════════════════════════════════════════════════════════

function switchWfStep(btn){
  document.querySelectorAll('.wf-step-btn').forEach(function(b){
    b.style.background='transparent';b.style.color='#64748b';
  });
  btn.style.background='#a78bfa';btn.style.color='#0f172a';
  document.querySelectorAll('.wf-panel').forEach(function(p){p.style.display='none'});
  document.getElementById(btn.dataset.ws).style.display='block';
}

function wfNextStep(stepId){
  document.querySelectorAll('.wf-step-btn').forEach(function(b){
    if(b.dataset.ws===stepId){
      b.style.background='#a78bfa';b.style.color='#0f172a';
    }else{
      b.style.background='transparent';b.style.color='#64748b';
    }
  });
  document.querySelectorAll('.wf-panel').forEach(function(p){p.style.display='none'});
  document.getElementById(stepId).style.display='block';
  // Auto-fill B3 product prompt from B1 Main script
  if(stepId==='wf-s3'){
    var productPrompt=document.getElementById('wfProductPrompt');
    var mainScript=document.getElementById('wfOut_main');
    if(productPrompt&&mainScript&&mainScript.value.trim()&&!productPrompt.value.trim()){
      productPrompt.value=mainScript.value.trim();
      productPrompt.style.borderColor='#a78bfa';
      setTimeout(function(){productPrompt.style.borderColor='#334155'},3000);
    }
  }
  // Update B5 reference thumbnails when navigating there
  if(stepId==='wf-s5')wfUpdateB5Refs();
}

function wfUpdateB5Refs(){
  var pt=document.getElementById('wfB5PersonThumb');
  var prt=document.getElementById('wfB5ProductThumb');
  var st=document.getElementById('wfB5RefStatus');
  if(!pt||!prt)return;
  // Show Person A as primary thumb, overlay B indicator if present
  if(_wfPersonADataUrl){
    var overlay=_wfPersonBDataUrl?'<span style="position:absolute;bottom:0;right:0;background:#fbbf24;color:#0f172a;font-size:7px;font-weight:800;padding:1px 3px;border-radius:2px">+B</span>':'';
    pt.style.position='relative';
    pt.innerHTML='<img src="'+_wfPersonADataUrl+'" style="width:100%;height:100%;object-fit:cover;border-radius:3px">'+overlay;
    pt.style.borderStyle='solid';pt.style.borderColor='#a78bfa';
  }else if(_wfPersonBDataUrl){
    pt.innerHTML='<img src="'+_wfPersonBDataUrl+'" style="width:100%;height:100%;object-fit:cover;border-radius:3px">';
    pt.style.borderStyle='solid';pt.style.borderColor='#fbbf24';
  }
  if(_wfProductDataUrl){
    prt.innerHTML='<img src="'+_wfProductDataUrl+'" style="width:100%;height:100%;object-fit:cover;border-radius:3px">';
    prt.style.borderStyle='solid';prt.style.borderColor='#a78bfa';
  }
  var count=(_wfPersonADataUrl?1:0)+(_wfPersonBDataUrl?1:0)+(_wfProductDataUrl?1:0);
  if(count)st.innerHTML='<span style="color:#6ee7b7">'+count+' ref image'+(count>1?'s':'')+' will be attached (Gemini only)</span>';
  else st.innerHTML='<span style="color:#fbbf24">No reference images — generate in B2/B3 first</span>';
}

// Global state: store B2/B3 generated images for cross-step linking
var _wfPersonADataUrl=null;  // B2 Person A — Receiver (POD) / User (FBA)
var _wfPersonBDataUrl=null;  // B2 Person B — Giver (POD) / Beneficiary (FBA)
var _wfProductDataUrl=null;  // B3 output (product/main image)
// Back-compat alias: legacy _wfPersonDataUrl = Person A
Object.defineProperty(window,'_wfPersonDataUrl',{
  get:function(){return _wfPersonADataUrl},
  set:function(v){_wfPersonADataUrl=v}
});

function _wfGetRefImages(){
  return [_wfPersonADataUrl,_wfPersonBDataUrl,_wfProductDataUrl].filter(Boolean);
}
// Note: _wfGetRefImagesForType(key) is the preferred version — filters by image type

// Resize image to max dimension to keep API payload small (~200KB per image)
function _wfResizeImage(dataUrl,maxSize,callback){
  var img=new Image();
  img.onload=function(){
    var w=img.width,h=img.height;
    if(w<=maxSize&&h<=maxSize){callback(dataUrl);return}
    var scale=maxSize/Math.max(w,h);
    var canvas=document.createElement('canvas');
    canvas.width=Math.round(w*scale);canvas.height=Math.round(h*scale);
    var ctx=canvas.getContext('2d');
    ctx.drawImage(img,0,0,canvas.width,canvas.height);
    callback(canvas.toDataURL('image/jpeg',0.85));
  };
  img.onerror=function(){callback(dataUrl)};
  img.src=dataUrl;
}

function wfPreviewUpload(input,previewId,placeholderId){
  if(!input.files||!input.files[0])return;
  var reader=new FileReader();
  reader.onload=function(e){
    var prev=document.getElementById(previewId);
    var ph=document.getElementById(placeholderId);
    if(ph)ph.style.display='none';
    var existing=prev.querySelector('img');
    if(existing)existing.remove();
    var img=document.createElement('img');
    img.src=e.target.result;
    img.style.cssText='width:100%;height:100%;object-fit:contain';
    prev.appendChild(img);
    // Resize and save to global state for cross-step linking (max 1024px for API)
    _wfResizeImage(e.target.result,1024,function(resized){
      if(previewId==='wfPersonPreview'||previewId==='wfPersonPreviewA')_wfPersonADataUrl=resized;
      else if(previewId==='wfPersonPreviewB')_wfPersonBDataUrl=resized;
      else if(previewId==='wfProductPreview')_wfProductDataUrl=resized;
    });
    // Clear input value so user can re-select the same file next time
    try{input.value=''}catch(err){}
  };
  reader.readAsDataURL(input.files[0]);
}

function wfPreviewThumb(input,previewId){
  if(!input.files||!input.files[0])return;
  var reader=new FileReader();
  reader.onload=function(e){
    var prev=document.getElementById(previewId);
    prev.innerHTML='<img src="'+e.target.result+'" style="width:100%;height:100%;object-fit:cover;border-radius:5px">';
  };
  reader.readAsDataURL(input.files[0]);
}

function wfLoadScript(){
  // Collect all section outputs into one script for B4
  var parts=[];
  var ids=['wfOut_main','wfOut_usp','wfOut_ba','wfOut_comp','wfOut_feat','wfOut_detail','wfOut_guide'];
  var labels=['MAIN','USP','BEFORE-AFTER','COMPARISON','FEATURES','DETAILS','CUSTOM GUIDE'];
  for(var i=0;i<ids.length;i++){
    var el=document.getElementById(ids[i]);
    if(el&&el.value.trim()){parts.push('=== '+labels[i]+' ===\n'+el.value.trim())}
  }
  if(parts.length)document.getElementById('wfScriptInput').value=parts.join('\n\n');
}

function _wfCallTextAPI(prompt,callback){
  var cfg=getImageConfig();
  var model=cfg.modelTextGen||'gpt-5.4';
  // Timeout: 180s — Gemini Pro / GPT-5 Pro can be slow on long prompts
  var TIMEOUT_MS=180000;
  var ctrl=(typeof AbortController!=='undefined')?new AbortController():null;
  var startedAt=Date.now();
  var timedOut=false;
  var timer=setTimeout(function(){
    timedOut=true;
    if(ctrl)try{ctrl.abort()}catch(_){}
  },TIMEOUT_MS);
  var elapsed=function(){return ((Date.now()-startedAt)/1000).toFixed(1)+'s'};
  console.log('[wfCallTextAPI] model=',model,'prompt.length=',prompt.length);
  var done=function(err,text){
    clearTimeout(timer);
    if(err)console.warn('[wfCallTextAPI] ERROR after',elapsed(),'→',err);
    else console.log('[wfCallTextAPI] OK after',elapsed(),'len=',(text||'').length);
    callback(err,text);
  };
  var fetchOpts={method:'POST',headers:{'Content-Type':'application/json'}};
  if(ctrl)fetchOpts.signal=ctrl.signal;
  if(model.startsWith('gemini')){
    if(!cfg.geminiKey){done('Error: Gemini API key not set');return}
    fetchOpts.body=JSON.stringify({contents:[{parts:[{text:prompt}]}]});
    fetch('https://generativelanguage.googleapis.com/v1beta/models/'+model+':generateContent?key='+cfg.geminiKey,fetchOpts)
    .then(function(r){return r.json()}).then(function(d){
      if(d.candidates&&d.candidates[0]){
        var cand=d.candidates[0];
        var parts=cand.content&&cand.content.parts;
        if(!parts||!parts[0]||typeof parts[0].text!=='string'){
          var fr=cand.finishReason||(cand.safetyRatings?'safety block':'no text part');
          done('Gemini returned no text. finishReason='+fr+' (after '+elapsed()+')');
          return;
        }
        var u=d.usageMetadata||{};
        var inTok=u.promptTokenCount||_estimateTokens(prompt);
        var outTok=u.candidatesTokenCount||_estimateTokens(parts[0].text||'');
        _trackApiUsage({model:model,kind:'text',cost:_textCost(model,inTok,outTok),inTok:inTok,outTok:outTok});
        done(null,parts[0].text);
      }
      else done('API error: '+(d.error&&d.error.message||JSON.stringify(d)).substring(0,300));
    }).catch(function(e){
      if(timedOut)done('Timed out after '+(TIMEOUT_MS/1000)+'s. The model is taking too long — try a faster model (Gemini 3 Flash) or shorter prompt.');
      else done('Network error: '+(e&&e.message||String(e)));
    });
  }else{
    if(!cfg.openaiKey){done('Error: OpenAI API key not set');return}
    fetchOpts.headers['Authorization']='Bearer '+cfg.openaiKey;
    fetchOpts.body=JSON.stringify({model:model,messages:[{role:'user',content:prompt}],temperature:0.7});
    fetch('https://api.openai.com/v1/chat/completions',fetchOpts)
    .then(function(r){return r.json()}).then(function(d){
      if(d.choices&&d.choices[0]){
        var u=d.usage||{};
        var inTok=u.prompt_tokens||_estimateTokens(prompt);
        var outTok=u.completion_tokens||_estimateTokens(d.choices[0].message.content||'');
        _trackApiUsage({model:model,kind:'text',cost:_textCost(model,inTok,outTok),inTok:inTok,outTok:outTok});
        done(null,d.choices[0].message.content);
      }
      else done('API error: '+(d.error&&d.error.message||JSON.stringify(d)).substring(0,300));
    }).catch(function(e){
      if(timedOut)done('Timed out after '+(TIMEOUT_MS/1000)+'s. The model is taking too long — try a faster model (GPT-5.4 Mini) or shorter prompt.');
      else done('Network error: '+(e&&e.message||String(e)));
    });
  }
}

function _wfCallV98TextAPI(prompt,callback){
  var cfg=getImageConfig();
  var model=cfg.modelTextGen||'gpt-5.4';
  var v98Key=cfg.v98Key||'';
  if(!v98Key){callback('Error: v98store API key not set');return}
  var TIMEOUT_MS=180000;
  var ctrl=(typeof AbortController!=='undefined')?new AbortController():null;
  var startedAt=Date.now();
  var timedOut=false;
  var timer=setTimeout(function(){
    timedOut=true;
    if(ctrl)try{ctrl.abort()}catch(_){}
  },TIMEOUT_MS);
  var elapsed=function(){return ((Date.now()-startedAt)/1000).toFixed(1)+'s'};
  console.log('[wfCallV98TextAPI] model=',model,'prompt.length=',prompt.length);
  var done=function(err,text){
    clearTimeout(timer);
    if(err)console.warn('[wfCallV98TextAPI] ERROR after',elapsed(),'→',err);
    else console.log('[wfCallV98TextAPI] OK after',elapsed(),'len=',(text||'').length);
    callback(err,text);
  };
  var fetchOpts={
    method:'POST',
    headers:{'Content-Type':'application/json','Authorization':'Bearer '+v98Key},
    body:JSON.stringify({model:model,messages:[{role:'user',content:prompt}],temperature:0.7})
  };
  if(ctrl)fetchOpts.signal=ctrl.signal;
  fetch(B+'/api/v98_proxy?path=chat/completions',fetchOpts)
  .then(function(r){return r.json()}).then(function(d){
    if(d.choices&&d.choices[0]&&d.choices[0].message){
      var text=d.choices[0].message.content||'';
      var u=d.usage||{};
      var inTok=u.prompt_tokens||_estimateTokens(prompt);
      var outTok=u.completion_tokens||_estimateTokens(text);
      _trackApiUsage({model:model+'-v98',kind:'text',cost:_textCost(model,inTok,outTok),inTok:inTok,outTok:outTok});
      done(null,text);
    }else{
      done('v98store API error: '+(d.error&&d.error.message||JSON.stringify(d)).substring(0,300));
    }
  }).catch(function(e){
    if(timedOut)done('Timed out after '+(TIMEOUT_MS/1000)+'s via v98store. Try a faster Text / Prompt Gen model or a shorter prompt.');
    else done('v98store network error: '+(e&&e.message||String(e)));
  });
}

// === Seedream (BytePlus ARK) ============================================
// API: POST https://ark.ap-southeast.bytepluses.com/api/v3/images/generations
// Auth: Bearer ARK_API_KEY
// Body: {model, prompt, image (string|array<string>, base64 data URI or URL, 1-10), size ("1K"|"2K"|"4K"|"WxH"), response_format ("url"|"b64_json"), watermark (bool), sequential_image_generation ("disabled"|"enabled")}
// Resp: {created, data: [{url, b64_json?, revised_prompt}]}
function _seedreamSize(aspect,resolution){
  // Map dashboard aspect/resolution → Seedream size string. Use specific dims for non-square ratios.
  var R={'1K':'1024','2K':'2048','4K':'4096'};
  var base=R[resolution]||R['2K'];
  if(aspect==='16:9')return base+'x'+Math.round(base*9/16);
  if(aspect==='9:16')return Math.round(base*9/16)+'x'+base;
  if(aspect==='4:3')return base+'x'+Math.round(base*3/4);
  if(aspect==='3:4')return Math.round(base*3/4)+'x'+base;
  if(aspect==='21:9')return base+'x'+Math.round(base*9/21);
  if(aspect==='3:2')return base+'x'+Math.round(base*2/3);
  if(aspect==='2:3')return Math.round(base*2/3)+'x'+base;
  // square / unknown / 'auto' → use the resolution token directly
  return resolution==='1K'||resolution==='2K'||resolution==='4K'?resolution:'2K';
}
function _seedreamCall(opts,callback){
  // opts = {model, prompt, refs:[dataUri], size:string, watermark:bool, n:number, arkKey}
  if(!opts.arkKey){callback('Error: BytePlus ARK API key not set');return}
  var body={
    model:opts.model,
    prompt:opts.prompt,
    size:opts.size||'2K',
    response_format:'b64_json',
    watermark:!!opts.watermark
  };
  if(opts.refs&&opts.refs.length){
    body.image=opts.refs.length===1?opts.refs[0]:opts.refs.slice(0,10);
  }
  var reqBody;
  try{reqBody=JSON.stringify(body)}
  catch(e){callback('Error: image data too large');return}
  // Route via local MCP proxy to bypass CORS — BytePlus ARK doesn't send CORS headers for browser fetch
  fetch(B+'/api/seedream_proxy',{
    method:'POST',
    headers:{'Content-Type':'application/json','Authorization':'Bearer '+opts.arkKey},
    body:reqBody
  }).then(function(r){return r.json()}).then(function(d){
    if(d.data&&d.data[0]){
      _trackApiUsage({model:opts.model,kind:'image',cost:_imageCost(opts.model,opts.n||1),n:opts.n||1});
      var item=d.data[0];
      if(item.b64_json){callback(null,'data:image/jpeg;base64,'+item.b64_json);return}
      if(item.url){
        // Fetch URL → convert to data URI for consistency with rest of dashboard
        fetch(item.url).then(function(r){return r.blob()}).then(function(b){
          var fr=new FileReader();
          fr.onload=function(){callback(null,fr.result)};
          fr.onerror=function(){callback('Error reading image blob')};
          fr.readAsDataURL(b);
        }).catch(function(e){callback('Error fetching image URL: '+(e&&e.message||e))});
        return;
      }
      callback('No image data in response');
    }else{
      callback('API error: '+(d.error&&d.error.message||JSON.stringify(d).substring(0,200)));
    }
  }).catch(function(e){callback('Network error: '+(e&&e.message||String(e)))});
}

// === v98store (OpenAI-compatible GPT Image proxy) =======================
// Model value "<name>-v98" (e.g. "gpt-image-2-v98") routes to v98store via the
// local /api/v98_proxy (avoids CORS). Real upstream model name = value minus "-v98".
function _imgIsV98(model){return /-v98$/.test(model||'')}
function _imgRealModel(model){return (model||'').replace(/-v98$/,'')}
function _imgGenUrl(model){return _imgIsV98(model)?(B+'/api/v98_proxy?path=images/generations'):'https://api.openai.com/v1/images/generations'}
function _imgEditUrl(model){return _imgIsV98(model)?(B+'/api/v98_proxy?path=images/edits'):'https://api.openai.com/v1/images/edits'}
function _imgApiKey(model,cfg){return _imgIsV98(model)?((cfg&&cfg.v98Key)||''):((cfg&&cfg.openaiKey)||'')}
function _imgKeyLabel(model){return _imgIsV98(model)?'v98store':'OpenAI'}

function _wfCallImageAPI(prompt,callback,referenceImages,forceModel,opts){
  // opts (optional): {forceResolution:'1K'|'2K'|'4K', quality:'low'|'medium'|'high'} — per-call overrides (used by B2 person gen)
  var cfg=getImageConfig();
  var model=forceModel||cfg.modelImageGen||'gemini-3.1-flash-image-preview';
  var aspect=cfg.aspectRatio||'1:1';
  var numImages=parseInt(cfg.numImages)||1;
  var outputFormat=cfg.outputFormat||'image/png';
  var resolution=(opts&&opts.forceResolution)?opts.forceResolution:(cfg.resolution||'1K');
  // Map output format to API-compatible mime
  var mimeType=outputFormat==='image/jpeg'?'image/jpeg':outputFormat==='image/webp'?'image/webp':'image/png';
  // Map aspect ratio for OpenAI (only supports specific sizes)
  var openaiSize='1024x1024';
  if(aspect==='16:9')openaiSize='1792x1024';
  else if(aspect==='9:16')openaiSize='1024x1792';
  else if(aspect==='4:3')openaiSize='1536x1024';
  else if(aspect==='3:4')openaiSize='1024x1536';

  if(model.startsWith('seedream')){
    _seedreamCall({
      model:model,
      prompt:prompt,
      refs:referenceImages||[],
      size:_seedreamSize(aspect,resolution),
      watermark:false,
      n:numImages,
      arkKey:cfg.arkKey
    },callback);
    return;
  }
  if(model.startsWith('imagen')){
    // Imagen REST API: :predict with parameters (sampleCount, aspectRatio, imageSize)
    // Note: outputMimeType is SDK-only, REST returns PNG by default
    if(!cfg.geminiKey){callback('Error: Gemini API key not set');return}
    var imagenParams={sampleCount:numImages,aspectRatio:aspect};
    if(resolution==='2K')imagenParams.imageSize='2K';
    else if(resolution==='4K')imagenParams.imageSize='2K'; // max 2K for Imagen
    fetch('https://generativelanguage.googleapis.com/v1beta/models/'+model+':predict?key='+cfg.geminiKey,{
      method:'POST',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({instances:[{prompt:prompt}],parameters:imagenParams})
    }).then(function(r){return r.json()}).then(function(d){
      if(d.predictions&&d.predictions[0]){
        _trackApiUsage({model:model,kind:'image',cost:_imageCost(model,numImages),n:numImages});
        callback(null,'data:image/png;base64,'+d.predictions[0].bytesBase64Encoded);
      }
      else callback('API error: '+(d.error&&d.error.message||JSON.stringify(d)));
    }).catch(function(e){callback('Network error: '+(e&&e.message||String(e)))});
  }else if(model.startsWith('gemini')){
    // Gemini Native: imageConfig + multimodal reference images support
    if(!cfg.geminiKey){callback('Error: Gemini API key not set');return}
    var genConfig={responseModalities:['IMAGE'],imageConfig:{aspectRatio:aspect,imageSize:resolution==='4K'?'2K':resolution}};
    // Build multimodal parts: text prompt + optional reference images
    var contentParts=[{text:prompt}];
    if(referenceImages&&referenceImages.length){
      referenceImages.forEach(function(dataUrl){
        if(!dataUrl||typeof dataUrl!=='string')return;
        var match=dataUrl.match(/^data:([^;]+);base64,(.+)$/);
        if(match){contentParts.push({inlineData:{mimeType:match[1],data:match[2]}})}
      });
    }
    var reqBody;
    try{reqBody=JSON.stringify({contents:[{parts:contentParts}],generationConfig:genConfig})}
    catch(e){callback('Error building request: image data too large or invalid');return}
    fetch('https://generativelanguage.googleapis.com/v1beta/models/'+model+':generateContent?key='+cfg.geminiKey,{
      method:'POST',headers:{'Content-Type':'application/json'},
      body:reqBody
    }).then(function(r){return r.json()}).then(function(d){
      var cand=d.candidates&&d.candidates[0];
      var parts=cand&&cand.content&&cand.content.parts;
      if(parts&&parts.length){
        for(var i=0;i<parts.length;i++){
          if(parts[i].inlineData){
            _trackApiUsage({model:model,kind:'image',cost:_imageCost(model,1),n:1});
            callback(null,'data:'+parts[i].inlineData.mimeType+';base64,'+parts[i].inlineData.data);return
          }
        }
        callback('No image in response. Finish reason: '+(cand.finishReason||'unknown'));
      }else{
        var reason=cand&&(cand.finishReason||cand.safetyRatings&&'safety block');
        callback('API error: '+(reason?'Blocked ('+reason+')':(d.error&&d.error.message)||JSON.stringify(d).substring(0,200)));
      }
    }).catch(function(e){callback('Network error: '+(e&&e.message||String(e)))});
  }else{
    var _ak=_imgApiKey(model,cfg);
    if(!_ak){callback('Error: '+_imgKeyLabel(model)+' API key not set');return}
    var hasRefs=referenceImages&&referenceImages.length&&model.indexOf('gpt-image')===0;
    if(hasRefs){
      // GPT Image with refs → /v1/images/edits (multipart form-data)
      var fd=new FormData();
      fd.append('model',_imgRealModel(model));
      fd.append('prompt',prompt);
      fd.append('n',String(numImages));
      fd.append('size',openaiSize);
      if(opts&&opts.quality&&model.indexOf('gpt-image')===0)fd.append('quality',opts.quality);
      var added=0;
      for(var i=0;i<referenceImages.length;i++){
        var du=referenceImages[i];
        if(!du||typeof du!=='string')continue;
        var m=du.match(/^data:([^;]+);base64,(.+)$/);
        if(!m)continue;
        try{
          var bin=atob(m[2]);var arr=new Uint8Array(bin.length);
          for(var j=0;j<bin.length;j++)arr[j]=bin.charCodeAt(j);
          var ext=m[1]==='image/jpeg'?'jpg':m[1]==='image/webp'?'webp':'png';
          fd.append('image[]',new Blob([arr],{type:m[1]}),'ref'+i+'.'+ext);
          added++;
        }catch(e){}
      }
      if(!added){callback('Error: could not encode reference images');return}
      fetch(_imgEditUrl(model),{
        method:'POST',headers:{'Authorization':'Bearer '+_ak},body:fd
      }).then(function(r){return r.json()}).then(function(d){
        if(d.data&&d.data[0]&&d.data[0].b64_json){
          _trackApiUsage({model:model,kind:'image',cost:_imageCost(model,numImages),n:numImages});
          callback(null,'data:'+mimeType+';base64,'+d.data[0].b64_json);
        }
        else callback('API error: '+(d.error&&d.error.message||JSON.stringify(d).substring(0,200)));
      }).catch(function(e){callback('Network error: '+(e&&e.message||String(e)))});
    }else{
      var openaiBody={model:_imgRealModel(model),prompt:prompt,n:numImages,size:openaiSize,response_format:'b64_json'};
      if(opts&&opts.quality&&model.indexOf('gpt-image')===0)openaiBody.quality=opts.quality;
      if(mimeType!=='image/png')openaiBody.output_format=mimeType==='image/jpeg'?'jpeg':'webp';
      fetch(_imgGenUrl(model),{
        method:'POST',headers:{'Content-Type':'application/json','Authorization':'Bearer '+_ak},
        body:JSON.stringify(openaiBody)
      }).then(function(r){return r.json()}).then(function(d){
        if(d.data&&d.data[0]){
          _trackApiUsage({model:model,kind:'image',cost:_imageCost(model,numImages),n:numImages});
          callback(null,'data:'+mimeType+';base64,'+d.data[0].b64_json);
        }
        else callback('API error: '+(d.error&&d.error.message||JSON.stringify(d)));
      }).catch(function(e){callback('Network error: '+(e&&e.message||String(e)))});
    }
  }
}

function wfScrapeSupplier(){
  var urlInput=document.getElementById('wfSupplierUrl');
  var url=(urlInput?urlInput.value.trim():'');
  var status=document.getElementById('wfSupplierStatus');
  if(!url){if(status)status.innerHTML='<span style="color:#fca5a5">Enter a supplier URL</span>';return}
  var btn=document.getElementById('btnWfScrapeSupplier');
  if(status)status.innerHTML='<span style="color:#fbbf24">Scraping supplier...</span>';
  if(btn){btn.disabled=true;btn.style.opacity='0.6'}
  fetch(B+'/api/scrape_supplier?url='+encodeURIComponent(url))
  .then(function(r){return r.json()})
  .then(function(d){
    if(btn){btn.disabled=false;btn.style.opacity='1'}
    if(!d.ok){if(status)status.innerHTML='<span style="color:#fca5a5">'+(d.error||'failed').substring(0,120)+'</span>';return}
    // Format supplier specs into wfMyProductInfo textarea
    var lines=[];
    if(d.title)lines.push('PRODUCT TITLE (from supplier): '+d.title);
    if(d.url)lines.push('SUPPLIER LINK: '+d.url);
    if(d.specs && d.specs.length){
      lines.push('');
      lines.push('=== PRODUCT SPECS (from supplier) ===');
      d.specs.forEach(function(s){lines.push('- '+s.label+': '+s.value)});
    }
    if(d.size_options && d.size_options.length){
      lines.push('');
      lines.push('SIZE OPTIONS:');
      lines.push('- '+d.size_options.join(' | '));
    }
    if(d.description){
      lines.push('');
      lines.push('SUPPLIER DESCRIPTION:');
      lines.push(d.description);
    }
    if(d.raw_lines && d.raw_lines.length){
      lines.push('');
      lines.push('SPEC SNIPPETS (raw text containing spec keywords):');
      d.raw_lines.slice(0,20).forEach(function(t){lines.push('- '+t)});
    }
    // Preserve any user-added notes above the auto-fill (separated by ===AUTO===)
    var el=document.getElementById('wfMyProductInfo');
    if(el){
      var existing=(el.value||'').trim();
      var marker='=== AUTO-FILLED FROM SUPPLIER ===';
      var userPart='';
      if(existing){
        // If existing has the marker, keep only the part above it
        var markerIdx=existing.indexOf(marker);
        userPart=markerIdx>=0?existing.substring(0,markerIdx).trim():existing;
      }
      el.value=(userPart?userPart+'\n\n':'')+marker+'\n'+lines.join('\n');
    }
    if(status)status.innerHTML='<span style="color:#6ee7b7">✓ '+(d.specs||[]).length+' specs, '+(d.images||[]).length+' imgs</span>';
  })
  .catch(function(e){
    if(btn){btn.disabled=false;btn.style.opacity='1'}
    if(status)status.innerHTML='<span style="color:#fca5a5">Network error: '+(e&&e.message||e)+'</span>';
  });
}

function wfScrapeUrl(){
  var urlInput=document.getElementById('wfScrapeUrl');
  var url=urlInput.value.trim();
  if(!url){document.getElementById('wfScrapeStatus').innerHTML='<span style="color:#fca5a5">Enter a URL</span>';return}
  if(!/amazon\.|etsy\.com/.test(url)){document.getElementById('wfScrapeStatus').innerHTML='<span style="color:#fca5a5">Only Amazon/Etsy</span>';return}
  var status=document.getElementById('wfScrapeStatus');
  var btn=document.getElementById('btnWfScrape');
  status.innerHTML='<span style="color:#fbbf24">Scraping...</span>';
  btn.disabled=true;btn.style.opacity='0.6';
  fetch(B+'/api/scrape_listing?url='+encodeURIComponent(url))
  .then(function(r){return r.json()})
  .then(function(d){
    btn.disabled=false;btn.style.opacity='1';
    if(!d.ok){status.innerHTML='<span style="color:#fca5a5">'+d.error+'</span>';return}
    // Format competitor info text
    var lines=[];
    if(d.title)lines.push('PRODUCT TITLE: '+d.title);
    if(d.url)lines.push('LINK: '+d.url);
    if(d.bullets&&d.bullets.length){
      lines.push('');
      lines.push('BULLET POINTS:');
      d.bullets.forEach(function(b,i){lines.push('  '+(i+1)+'. '+b)});
    }
    if(d.description){
      lines.push('');
      lines.push('PRODUCT DESCRIPTION:');
      lines.push(d.description);
    }
    if(d.aplus_text&&d.aplus_text.length){
      lines.push('');
      lines.push('A+ CONTENT TEXT:');
      d.aplus_text.forEach(function(t){lines.push('  - '+t)});
    }
    document.getElementById('wfCompetitorInfo').value=lines.join('\n');
    // Show scraped images
    var imagesBar=document.getElementById('wfScrapedImagesBar');
    var imagesContainer=document.getElementById('wfScrapedImages');
    var allImgs=(d.images||[]);
    var aplusImgs=(d.aplus_images||[]);
    // Save competitor main image for B3 "Generate from competitor" button
    _wfCompetitorMainImage=allImgs[0]||null;
    var btnGenComp=document.getElementById('btnWfGenFromComp');
    if(btnGenComp){
      btnGenComp.disabled=!_wfCompetitorMainImage;
      btnGenComp.style.opacity=_wfCompetitorMainImage?'1':'0.5';
      btnGenComp.title=_wfCompetitorMainImage?'Generate our product using competitor main as reference':'Scrape Amazon/Etsy link in B1 first';
    }
    if(allImgs.length||aplusImgs.length){
      imagesBar.style.display='block';
      document.getElementById('wfScrapedImgCount').textContent=allImgs.length+' imgs';
      document.getElementById('wfScrapedAplusCount').textContent=aplusImgs.length+' imgs';
      var html='';
      allImgs.forEach(function(src){
        html+='<img src="'+src+'" style="height:64px;border-radius:4px;border:2px solid #a78bfa;flex-shrink:0;cursor:pointer;transition:.2s" title="Listing image" onclick="window.open(this.src)" onerror="this.style.display=\'none\'">';
      });
      if(aplusImgs.length){
        html+='<div style="width:1px;background:#334155;margin:0 4px;flex-shrink:0"></div>';
        aplusImgs.forEach(function(src){
          html+='<img src="'+src+'" style="height:64px;border-radius:4px;border:2px solid #fbbf24;flex-shrink:0;cursor:pointer;transition:.2s" title="A+ Content" onclick="window.open(this.src)" onerror="this.style.display=\'none\'">';
        });
      }
      imagesContainer.innerHTML=html;
    }else{
      imagesBar.style.display='none';
    }
    // Reviews: store + display + auto-summarize
    if(d.reviews && d.reviews.length){
      _wfRawReviews=d.reviews;
      _wfDisplayRawReviews(d.reviews,d.overall_rating,d.total_reviews);
      // Auto-summarize via GPT (async, doesn't block)
      wfSummarizeReviews();
    }else{
      _wfRawReviews=null;
      var rb=document.getElementById('wfReviewInsightsBar');
      if(rb)rb.style.display='none';
    }
    status.innerHTML='<span style="color:#6ee7b7">'+d.platform.toUpperCase()+': '+(d.bullets||[]).length+' bullets, '+(d.images||[]).length+' imgs, '+(d.aplus_images||[]).length+' A+, '+(d.reviews||[]).length+' reviews</span>';
  })
  .catch(function(e){
    btn.disabled=false;btn.style.opacity='1';
    status.innerHTML='<span style="color:#fca5a5">Error: '+e.message+'</span>';
  });
}

function switchWfOutTab(btn){
  document.querySelectorAll('.wfout-tab').forEach(function(b){
    b.style.background='transparent';b.style.color='#64748b';
  });
  btn.style.background='#1e293b';btn.style.color='#a78bfa';
  document.querySelectorAll('.wfout-panel').forEach(function(p){p.style.display='none'});
  document.getElementById(btn.dataset.wo).style.display='block';
}

var WF_SECTION_MAP={
  'AUDIENCE':'wfOut_audience','MAIN':'wfOut_main','USP':'wfOut_usp',
  'BEFORE_AFTER':'wfOut_ba','COMPARISON':'wfOut_comp','FEATURES':'wfOut_feat',
  'DETAILS':'wfOut_detail','CUSTOM_GUIDE':'wfOut_guide'
};

function wfParseScriptSections(text){
  var sections={};
  var current=null;
  var lines=text.split('\n');
  for(var i=0;i<lines.length;i++){
    var m=lines[i].match(/^===\s*SECTION:\s*(\w+)\s*===/);
    if(m){current=m[1];sections[current]='';continue}
    if(current!==null)sections[current]+=(sections[current]?'\n':'')+lines[i];
  }
  // Fill each textarea
  var filled=0;
  for(var key in WF_SECTION_MAP){
    var el=document.getElementById(WF_SECTION_MAP[key]);
    if(el&&sections[key]){el.value=sections[key].trim();filled++}
  }
  // Fallback: if no sections parsed (AI didn't follow format), put everything in audience
  if(!filled){
    document.getElementById('wfOut_audience').value=text;
  }
  return filled;
}

function _wfBuildScriptPromptFBA(comp,myProd){
  return 'You are an Amazon FBA listing image strategist following a strict Amazon-standard template.\n\n'
    +'Generate a STRUCTURED analysis for this FBA (non-personalized standard) product.\n'
    +'Use EXACTLY this format — each section starts with ===SECTION:NAME=== on its own line.\n'
    +_wfReviewInsightsBlock()+'\n'
    +'===SECTION:AUDIENCE===\n'
    +'Phân tích insight khách hàng Mỹ, trả lời chi tiết từng mục:\n'
    +'- Độ tuổi: (nhóm tuổi cụ thể 18-24, 25-34, 35-44, 45-54, 55+)\n'
    +'- Giới tính: (nam / nữ / cả hai)\n'
    +'- Thu nhập: (phân khúc bình dân / trung lưu / cao cấp)\n'
    +'- Thành phần gia đình: (độc thân / đã kết hôn / có con / có thú cưng)\n'
    +'- Tại sao tìm mua sản phẩm này: (động cơ chính, nhu cầu)\n'
    +'- Đặc thù công việc: (văn phòng / lao động tay chân / làm tại nhà / kinh doanh)\n'
    +'- Trình độ học vấn: (đại học / trung cấp / khác)\n'
    +'- Khu vực sinh sống: (thành phố / ngoại ô / nông thôn, cụ thể bang/vùng nếu phù hợp)\n\n'
    +'===SECTION:FUNCTIONS===\n'
    +'Phân tích đầy đủ TẤT CẢ công năng + lợi ích tương ứng (dựa vào bullet points và description):\n'
    +'- Công năng 1 → Lợi ích tương ứng\n'
    +'- Công năng 2 → Lợi ích tương ứng\n'
    +'- Công năng 3 → Lợi ích tương ứng\n'
    +'- Công năng 4 → Lợi ích tương ứng\n'
    +'- Công năng 5 (nếu có) → Lợi ích tương ứng\n'
    +'- Công năng 6 (nếu có) → Lợi ích tương ứng\n'
    +'Liệt kê đầy đủ, không dừng sớm. KHÔNG dùng từ cấm Amazon: cure/treat/prevent/100% effective/eco-friendly/best-selling/FDA approved/money-back guarantee/amazing...\n\n'
    +'===SECTION:HEAVEN_HELL===\n'
    +'Trạng thái "Địa Ngục" (trước khi dùng sản phẩm):\n'
    +'1. Vấn đề khách hàng gặp phải là gì?\n'
    +'2. Họ có cảm xúc như thế nào?\n'
    +'3. Họ trải qua mỗi ngày như thế nào?\n\n'
    +'Trạng thái "Thiên Đường" (sau khi dùng sản phẩm):\n'
    +'4. Sau khi sử dụng sản phẩm, khách hàng cảm thấy thế nào? Cảm xúc ra sao?\n'
    +'5. Khách hàng trải qua mỗi ngày như thế nào?\n\n'
    +'===SECTION:STYLE===\n'
    +'Tông màu chủ đạo bộ ảnh: (mô tả chi tiết cách phối màu dựa trên loại sản phẩm — ví dụ trắng + xanh dương nhạt cho thiết bị gia dụng, 2-3 câu)\n'
    +'Phong cách bộ ảnh: (mô tả chi tiết đặc điểm phong cách — hiện đại/tối giản/sang trọng/năng động, 2-3 câu)\n'
    +'HEADLINE_HEX_GRADIENT: 3 hex codes for the headline text gradient (top → middle → bottom). Format EXACTLY: #RRGGBB → #RRGGBB → #RRGGBB. Pick a gradient that matches the product hue and is used IDENTICALLY across ALL listing + A+ images. Example: #1E3A8A → #2BD1FC → #FFD700\n\n'
    +'===SECTION:MAIN===\n'
    +'Ảnh 1 - Ảnh MAIN (nền trắng theo chuẩn Amazon) — chỉ ảnh này KHÔNG có người:\n'
    +'- Mục đích: hiển thị sản phẩm trực quan, chuyên nghiệp\n'
    +'- Background: nền trắng hoàn toàn\n'
    +'- Bố cục: sản phẩm ở trung tâm, chiếm >85% khung hình, ánh sáng và bóng đổ 3D tự nhiên\n'
    +'- Màu sắc: tông màu thật của sản phẩm\n'
    +'- Logo trên sản phẩm (nếu có): vị trí hiển thị\n\n'
    +'===SECTION:USP===\n'
    +'Ảnh 2 - Ảnh USP HERO LIFESTYLE + USP CALLOUT (kết hợp, info-rich):\n'
    +'- HERO: B2 protagonist (USER) đang dùng/cầm sản phẩm là focal point (~45-55% frame).\n'
    +'- USP CALLOUTS: 3-4 callout xung quanh người+sản phẩm. Mỗi callout = 1 icon FLAT 2D (clean pictogram modern UI — Lucide/Feather/Heroicons style, single-tone hoặc 2-tone, KHÔNG 3D, KHÔNG glossy, KHÔNG bevel) + label CỤ THỂ (vd "Holds Up to 400 LBS", "Heavy Duty Steel"). Có thể đặt trong pill rounded clean (light fill, thin border 1-2px). Connector lines mảnh OK.\n'
    +'- Bối cảnh: phù hợp use-case (workshop / garage / kitchen / bathroom...).\n'
    +'- Headline trên đầu: ≤8 chữ, embossed/gradient 3D, conveys core benefit. Xuất hiện ĐÚNG 1 lần.\n'
    +'- Background: phù hợp use-case, có thể nhiều màu để tạo chiều sâu, NHƯNG không cạnh tranh với hero.\n'
    +'- Chỉ 1 người (B2 USER). PHOTOREAL SCENE + FLAT 2D UI OVERLAYS: sản phẩm chụp DSLR thật có volume tự nhiên, NHƯNG icon/text/pill là FLAT 2D modern UI (KHÔNG 3D bevel, KHÔNG glossy chrome, KHÔNG embossed type).\n\n'
    +'===SECTION:BEFORE_AFTER===\n'
    +'Ảnh 3 - Ảnh Before & After (CÙNG 1 USER - B2 protagonist - với 2 trạng thái cảm xúc):\n'
    +'- Mục đích: thể hiện vấn đề trước và sau khi dùng sản phẩm\n'
    +'- SAME SCENE / SAME CHARACTER / SAME SETTING: BEFORE và AFTER PHẢI là CÙNG 1 nhân vật (B2 protagonist), CÙNG 1 bối cảnh, CÙNG 1 góc máy, CÙNG 1 outfit, CÙNG 1 lighting setup, CÙNG 1 background props. KHÔNG đổi địa điểm, KHÔNG đổi đồ đạc, KHÔNG đổi camera angle, KHÔNG đổi quần áo, KHÔNG đổi tóc.\n'
    +'- 🔒 HARD RULE SIZE: panel BEFORE PHẢI visibly SMALLER hơn AFTER (tỷ lệ ≈30-40% : 60-70%). KHÔNG được 50/50, KHÔNG được BEFORE bằng hoặc lớn hơn AFTER. AFTER luôn là hero panel chiếm phần lớn frame.\n'
    +'- BEFORE (TRÁI, NHỎ HƠN ≈30-40% width): cùng nhân vật + cùng bối cảnh, biểu cảm BUỒN/thất vọng/uể oải. KHÔNG có sản phẩm trong frame. Lighting + màu sắc giữ nguyên (KHÔNG làm tối/đen trắng — chỉ biểu cảm là tiêu cực). Label "Before" nhỏ.\n'
    +'- AFTER (PHẢI, LỚN HƠN ≈60-70% width): CÙNG nhân vật + CÙNG bối cảnh, biểu cảm VUI SƯỚNG/hạnh phúc/rạng rỡ. CÓ sản phẩm (cầm/dùng). Lighting + màu sắc IDENTICAL với BEFORE. Label "After" lớn nổi bật.\n'
    +'- DUY NHẤT 2 thay đổi giữa BEFORE↔AFTER: (1) biểu cảm khuôn mặt, (2) sự xuất hiện của sản phẩm. MỌI THỨ KHÁC bất biến.\n'
    +'- ROLE: chỉ 1 USER (B2 protagonist). Không có installer hay beneficiary khác trong ảnh.\n'
    +'- Text: Before text nhỏ. After text lớn nổi bật\n\n'
    +'===SECTION:COMPARISON===\n'
    +'Ảnh 4 - Ảnh so sánh với đối thủ (CÓ USER sử dụng sản phẩm của mình):\n'
    +'- Mục đích: nhấn mạnh điểm vượt trội so với đối thủ\n'
    +'- Background: gradient đậm→sáng\n'
    +'- Bố cục: 2 cột. CẢ 2 CỘT đều dùng CÙNG 1 NGƯỜI = B2 protagonist (Person A) — same face, same identity — chỉ khác MOOD + sản phẩm.\n'
    +'   • Cột ĐỐI THỦ (bên TRÁI, xám/tối, low saturation): Person A đang cầm/dùng sản phẩm THAY THẾ / không custom (KHÔNG phải brand rival — phải là loại generic alternative thường gặp, vd custom topper thì đối thủ là topper trơn không khắc tên). Biểu cảm thất vọng/uể oải/khó chịu.\n'
    +'   • Cột MÌNH (bên PHẢI, sáng, vibrant): CÙNG Person A đó, đang dùng sản phẩm CỦA MÌNH, vui vẻ/hạnh phúc.\n'
    +'   • Same face cả 2 cột — chỉ khác cảm xúc + sản phẩm. Như "trước - sau" của cùng 1 người.\n'
    +'- 5-6 tiêu chí so sánh CỤ THỂ. Mỗi tiêu chí = 1 HÀNG có 3 phần: (a) **icon FLAT 2D đại diện cho tiêu chí** (vd microphone cho "Voice Assistant", home cho "Smart Home", motion-wave cho "Motion Sensor", thermometer cho "Temp Sensor", speaker-to-speaker cho "Multi-Room", lock cho "Privacy"); (b) chéo đỏ ✗ (cột TRÁI - đối thủ) hoặc tick xanh ✓ (cột PHẢI - mình); (c) label CỤ THỂ (vd "400 LBS Capacity", "Steel Frame", "Anti-Slip Feet"). Icon xuất hiện ở CẢ 2 cột (cùng 1 icon, cùng vị trí) — chỉ khác ✓ vs ✗. Icon FLAT 2D modern UI pictogram, KHÔNG glossy 3D. Label BIG BOLD đọc rõ.\n'
    +'- TRANSITION ICON (BẮT BUỘC): mũi tên đậm (→ hoặc ➜) ở giữa 2 cột chỉ từ PHẢI (đối thủ) sang TRÁI (mình), HOẶC badge tròn "VS" nằm trên đường chia. Icon nổi rõ (~8-12% chiều cao frame).\n'
    +'- Text trên đầu: headline FLAT 2D bold solid-color (vd "See The Difference", "Built Tougher"). KHÔNG 3D bevel, KHÔNG embossed, KHÔNG chrome metallic — chỉ flat poster typography.\n\n'
    +'===SECTION:FEATURES===\n'
    +'Ảnh 5 - Ảnh công năng + lợi ích (MULTI-ROLE: có thể có INSTALLER + BENEFICIARY):\n'
    +'- Mục đích: thể hiện 3-4 công năng + lợi ích cụ thể của sản phẩm (KHÁC với USP ở ảnh 2).\n'
    +'- Background: phù hợp loại sản phẩm (workshop, garage, kitchen...).\n'
    +'- ROLES:\n'
    +'   • INSTALLER/TECHNICIAN (B2 protagonist): đang cài đặt hoặc thao tác với sản phẩm\n'
    +'   • BENEFICIARY / BYSTANDER (OPTIONAL): 1-2 người KHÁC (DIFFERENT faces, NOT B2) trong cùng không gian — gia đình, khách, đồng nghiệp đang hưởng lợi gián tiếp\n'
    +'   • Nếu nhiều người, faces/ages/genders PHẢI khác B2.\n'
    +'- Bố cục: B2 protagonist tương tác sản phẩm. Xung quanh là **3-4 công năng** với icon 3D + label cụ thể (vd "Quick Release Lock", "Ergonomic Grip", "Anti-Slip Base", "Heavy Duty Steel"), mỗi callout pointing to specific product parts bằng connector lines/arrows mảnh.\n'
    +'- Mỗi công năng phải KHÁC USP đã nêu ở ảnh 2.\n'
    +'- Text trên: tiêu đề headline FLAT 2D bold solid-color nổi bật, đọc rõ ở thumbnail size. KHÔNG 3D bevel/embossed.\n\n'
    +'===SECTION:DETAILS===\n'
    +'Ảnh 6 - Ảnh cận cảnh chi tiết sản phẩm (CÓ USER/INSTALLER cầm/thao tác sản phẩm):\n'
    +'- Mục đích: cho thấy ĐẦY ĐỦ chi tiết thiết kế và spec sản phẩm.\n'
    +'- ROLE: B2 protagonist đóng vai USER hoặc INSTALLER — cầm/thao tác sản phẩm góc cận cảnh. Chỉ 1 người.\n'
    +'- Bố cục: close-up. Đường nét kích thước hiển thị với mũi tên ↔ ↕ (dimension callouts) đo các chiều của sản phẩm.\n'
    +'- Bên phải (hoặc bên dưới): hộp thông tin chi tiết — Model Number, Weight Capacity, Material, Color, Dimensions, Origin... layout dạng bảng spec rõ ràng, font monospace hoặc bold.\n'
    +'- 2-3 Zoom-in circles cho chi tiết thiết kế quan trọng (vd "Non-Slip Feet", "Hollow Design", "Storage Shelf", "Reinforced Joint") — connector lines từ circle đến đúng vị trí trên sản phẩm.\n'
    +'- Text: headline FLAT 2D bold solid-color + spec labels rõ ràng đọc được ở thumbnail. KHÔNG 3D bevel/embossed/chrome.\n\n'
    +'---\n=== COMPETITOR INFO (USE for: marketing positioning, audience, USP framing, messaging, customer pain points, occasion ideas) ===\n'+comp+'\n\n=== SUPPLIER / PRODUCT SPECS (USE for: physical product description — exact size, material, weight, dimensions, color, finish, build details. These are FACTS about MY product, not competitor) ===\n'+(myProd||'(no supplier specs provided — use competitor data as fallback, but mark spec details as approximate)')
    +'\n\nIMPORTANT: in image scripts, when describing the PRODUCT itself (its physical look, dimensions, material, what it\'s made of), pull facts from the SUPPLIER block. When describing AUDIENCE, OCCASIONS, MARKETING ANGLE, HEADLINE TONE, USE-CASES, pull from the COMPETITOR block + review insights. Do NOT confuse the two.'
    +'\n\n🔒 SUPPLIER-SPEC INJECTION (CRITICAL — applies to EVERY image script, not just Details):\n'
    +'• Every section of the image script (USP, BEFORE_AFTER, COMPARISON, FEATURES, DETAILS, CUSTOM_GUIDE) MUST explicitly reference at least the MATERIAL and SIZE/DIMENSIONS from the SUPPLIER block. Examples:\n'
    +'  - USP image: "Receiver wearing the {material} {product} (size {size})..."\n'
    +'  - Before/After: "...holding the {size} {material} {product}..."\n'
    +'  - Comparison: "Our {material} version vs plain alternative..."\n'
    +'  - Features: "Crafted from {material}, measuring {size}..."\n'
    +'  - Details: "Close-up of the {material} surface, total size {size}..."\n'
    +'  - Custom Guide: "Step 3: Receiver holding the finished {material} {size} {product}..."\n'
    +'• If supplier block contains GSM / weight / specific dimensions / fabric type / construction detail — pull those into the scene description so the AI can render the product with accurate physical properties.\n'
    +'• These specs should appear as part of the SCENE description (not as standalone text overlay on the image) — the goal is for the AI to know what the product physically is. Do NOT render the raw spec strings ("100% polyester satin, 125 GSM, 5x78\\"") as visible text on every image — only the headline/label text appears on-image. The specs guide what the AI DRAWS.\n'
    +'• If supplier block is empty/missing → write each section with a "[SUPPLIER SPEC PLACEHOLDER — material/size]" inline so user knows to fill it.'
    +'\n\nYêu cầu: mô tả chi tiết như designer brief. Chữ + sản phẩm + template + icon đều flat 2D modern, ảnh nền đa sắc.'
    +'\nCRITICAL LANGUAGE RULE: ALL text, headlines, sub-text, labels, icons-text, captions that will appear ON the FINAL IMAGE must be in ENGLISH. The analysis/script itself can be in Vietnamese for internal use, but every piece of text that ends up rendered in the generated image MUST be in English.'
    +'\nFORBIDDEN MARKETING CLAIMS (Amazon listing policy — do NOT propose these as headline / sub-line / label / badge text in your script): "Guaranteed / 100% / Lifetime guarantee", "#1 / Best / Top-rated / World\'s best", "Always / Never fails / Foolproof / Perfect", "Fast shipping / Free shipping / Same-day delivery", "Sale / % Off / Lowest price / Hot deal", "Cure / Heals / Doctor recommended / FDA approved", and Vietnamese equivalents "đảm bảo / chắc chắn / số 1 / ship nhanh / khẳng định / tốt nhất". Use descriptive instead: "Crafted with care", "Designed for daily use", "Premium materials", "Soft, breathable cotton", "Made with attention", "Personal touch", "Loved by customers".';
}

function _wfBuildScriptPromptPOD(comp,myProd){
  var baMode='receiver';try{var m=document.getElementById('wfBaMode');if(m&&m.value)baMode=m.value;}catch(e){}
  var baInstruction=baMode==='giver'
    ? 'GIVER-PAIN MODE — write the BEFORE/AFTER script with this exact role-mapping:\n'
      +'- BEFORE: ONLY PERSON B (GIFT GIVER) alone in the scene, looking STUCK / FRUSTRATED / overwhelmed (head in hands, staring at phone/laptop, tabs of generic gift options open, can\'t decide what to buy). NO Person A. NO product anywhere. Describe specific giver-struggle props (laptop, phone, browsing tabs, scattered gift catalogs, blank notebook).\n'
      +'- AFTER: SAME scene, but now BOTH PERSON B (GIVER) and PERSON A (RECEIVER) present together. Giver hands the customized product to receiver — receiver holds/wears/admires it. BOTH faces clearly visible, CLEARLY DIFFERENT faces, both joyful.'
    : 'RECEIVER-PAIN MODE — write the BEFORE/AFTER script with this exact role-mapping:\n'
      +'- BEFORE: ONLY PERSON A (RECEIVER) alone in the scene, looking SAD / disappointed / longing for something special. NO Person B. NO product in the frame. Describe specific receiver-mood props (empty desk, blank wall, generic store-bought items, plain decor — feeling that nothing is personal).\n'
      +'- AFTER: SAME scene, but now BOTH PERSON A (RECEIVER) and PERSON B (GIVER) present together. Giver hands the customized product to receiver — receiver wears/holds it beaming. BOTH faces clearly visible, CLEARLY DIFFERENT faces, both joyful.';
  return 'You are an Amazon listing image strategist and consumer psychologist.\n\n'
    +'Based on the competitor product info below, generate a STRUCTURED analysis with these sections.\n'
    +'IMPORTANT: Use EXACTLY this format — each section starts with ===SECTION:NAME=== on its own line.\n'
    +_wfReviewInsightsBlock()+'\n'
    +'===SECTION:AUDIENCE===\n'
    +'Analyze the TARGET AUDIENCE for this product:\n'
    +'1. GIFT GIVERS — Who buys this product as a gift? List 3-5 personas with:\n'
    +'   - Who they are (relationship, age, gender)\n'
    +'   - Occasion (birthday, anniversary, holiday, just because)\n'
    +'   - What motivates them (emotion, practicality, uniqueness)\n'
    +'   - Budget expectation\n'
    +'2. GIFT RECEIVERS — Who receives this product? List 3-5 personas with:\n'
    +'   - Who they are (relationship, age, gender)\n'
    +'   - Why they would love it (emotional connection, utility, decoration)\n'
    +'   - What they value most about personalized products\n'
    +'3. SELF-BUYERS — Who buys this for themselves? List 2-3 personas.\n\n'
    +'===SECTION:STYLE===\n'
    +'Color tone for the listing set: (1-2 sentences describing the dominant color theme that fits the product category — e.g. warm cream + caramel + gold for cozy gifts, navy + cyan + white for premium tech-style)\n'
    +'Visual style for the set: (1-2 sentences — modern / minimalist / premium / playful / lifestyle / cinematic — pick ONE consistent direction)\n'
    +'HEADLINE_HEX_GRADIENT: 3 hex codes for the headline text gradient (top → middle → bottom). Format EXACTLY: #RRGGBB → #RRGGBB → #RRGGBB. Pick a gradient that matches the product hue and is used IDENTICALLY across ALL listing + A+ images. Example: #1E3A8A → #2BD1FC → #FFD700\n\n'
    +'===SECTION:MAIN===\n'
    +'Image script for MAIN listing image. PRODUCT ONLY on clean white background, filling >85% of frame. No people, no props. Describe: product angle, lighting, shadows.\n\n'
    +'ROLE MAPPING FOR POD IMAGES:\n'
    +'- GIFT RECEIVER (B2 protagonist): the one who receives / wears / keeps the customized product.\n'
    +'- GIFT GIVER (a DIFFERENT person, DIFFERENT face from B2): the one presenting the gift, standing next to the receiver, handing it over, or smiling alongside.\n'
    +'Use receiver face = B2 reference. Giver face = different (vary age/gender if appropriate to scene, e.g., partner, family member, friend).\n\n'
    +'===SECTION:USP===\n'
    +'Image script for USP image — HERO LIFESTYLE + USP CALLOUT INFOGRAPHIC (combined).\n'
    +'LAYOUT (combine a real lifestyle moment with infographic callouts):\n'
    +'- HERO: PERSON A (RECEIVER / B2 protagonist) wearing or holding the customized product as the central subject. Person + product together = the visual focal point, occupying the central ~50-60% of the frame. The personalization (name/photo) on the product must be clearly readable (camera framing or angle ensures this).\n'
    +'- USP CALLOUTS: 3-4 USP callouts arranged AROUND the person+product (e.g. 2 left + 2 right, or one in each corner). Each callout = ONE FLAT 2D icon (clean pictogram, modern UI style — Lucide/Feather/Heroicons aesthetic, single-tone or 2-tone, NO 3D rendering, NO glossy fill, NO bevel/emboss, NO drop shadow on the icon glyph) + a SHORT label (2-3 words max, e.g. "Your Photo", "Your Name", "Premium Material", "Perfect Gift"). Callouts may sit inside a clean rounded pill (light fill, thin 1-2px border, flat icon + flat text inside). Connector lines/dots OK if subtle.\n'
    +'- HEADLINE: ONE main headline at the top, FLAT 2D bold solid-color (or simple flat gradient) typography, ≤7 words, conveying the core benefit (e.g. "Make Your Graduation Truly Yours"). NO 3D bevel, NO emboss, NO chrome/metallic shine, NO extruded type. Appears ONCE only.\n'
    +'- BACKGROUND: clean gradient or soft-blurred lifestyle scene (heavy bokeh, ≥f/2.0 feel) — context but never competing. Optional very-faded thematic silhouettes (~10% opacity) for theme reinforcement (e.g. faded grad caps, faded sunflowers).\n'
    +'- ONE person only (PERSON A). NO Person B in the USP image. The icons + labels live in the negative space around the person+product, not on top of them.\n'
    +'- LOOK: real DSLR-photographed person+product as the hero (natural depth, real shadows, healthy authentic face per global rules) + FLAT 2D modern UI overlays (poster headline + flat icon callouts). The photo scene has natural depth; the UI is flat 2D.\n'
    +'Describe: the person+product hero (pose, framing, expression), the 3-4 USP icons + their short labels + their positions around the hero, background style, ONE headline placed once at top.\n\n'
    +'===SECTION:BEFORE_AFTER===\n'
    +'Image script for Before-After on LIFESTYLE BACKGROUND.\n'
    +baInstruction+'\n'
    +'OUTPUT REQUIREMENTS: split-frame layout — BEFORE (left) is SMALLER (≈30-40% of width), AFTER (right) is LARGER (≈60-70% of width). HARD RULE: BEFORE panel MUST be visibly smaller than AFTER — NEVER 50/50, NEVER BEFORE bigger than AFTER. The visual weight clearly favors AFTER as the hero. Both halves share IDENTICAL setting/background/camera angle/lighting/color palette — they are TWO MOMENTS of the SAME SCENE, just framed at different sizes.\n'
    +'STRICT: between BEFORE and AFTER ONLY emotional state + presence of the second person + presence of the product change. Do NOT change setting, lighting, camera angle, or saturation between halves.\n'
    +'Describe: the single shared scene (location, props, lighting, camera angle) ONCE, then describe BEFORE (1 person, sad — small panel), then AFTER (both people, happy, with product — large panel), then text overlays. BEFORE label is small, AFTER label is large.\n\n'
    +'===SECTION:COMPARISON===\n'
    +'Image script for product comparison on LIFESTYLE BACKGROUND.\n'
    +'OUTPUT REQUIREMENTS: clean split-frame, both halves uncluttered with calm negative space. BOTH HALVES feature the SAME PERSON A (RECEIVER / B2 protagonist) — same face, same identity — only mood + product differ. LEFT (NON-CUSTOM SUBSTITUTE): Person A holding the typical plain version shoppers settle for (e.g. blank topper, unprinted pillow, blank mug — NOT a branded rival), unenthusiastic / underwhelmed expression, dull/grey scene. RIGHT (OURS): SAME Person A with our customized product, happy / vibrant / smiling.\n'
    +'COMPARISON POINTS: 2-3 SHORT comparison rows. Each ROW has THREE elements: (a) a FLAT 2D ICON metaphor representing the criterion (e.g. camera icon for "Photo Print", gem icon for "Premium Quality", heart icon for "Personal Touch", brush icon for "Custom Design") — modern UI flat pictogram, single-tone or 2-tone, NO 3D rendering, NO glossy fill; (b) ✓ or ✗ tick/cross next to the icon depending on side; (c) the short label (≤4 words). Each criterion icon appears ON BOTH sides (left = ✓, right = ✗) so the contrast reads at a glance.\n'
    +'TRANSITION ICON (REQUIRED): place a clear transition element AT THE CENTER DIVIDER between the two halves — a bold arrow (→ or ➜) pointing from RIGHT (substitute) toward LEFT (ours), OR a circular "VS" badge sitting on the dividing line. The icon should be visually prominent (~8-12% of frame height) but not cluttered.\n'
    +'Describe: simple background, both products as the heroes of each side, the center transition icon, 2-3 comparison rows (each = 3D criterion-icon + ✓/✗ + short label), the people.\n\n'
    +'===SECTION:FEATURES===\n'
    +'Image script for Features image on LIFESTYLE BACKGROUND.\n'
    +'OUTPUT REQUIREMENTS: clean editorial shot with negative space. ONE focal point = receiver + product. 2-3 feature callouts arranged around the hero, each callout = ONE FLAT 2D ICON (modern UI pictogram, single-tone or 2-tone, NO 3D rendering, NO glossy/metallic fill, NO bevel/emboss, NO drop shadow on the glyph) that visually REPRESENTS the idea (e.g. cushion icon for "Soft Comfort", shield icon for "Durable", droplet+cross icon for "Stain Resistant", paint-palette icon for "Custom Design") + a SHORT label (≤4 words) under the icon. Callouts may sit inside a clean flat pill. Each icon should be instantly recognizable — pick a metaphor that matches the feature meaning. Connector lines/dots from icon to the relevant product part are OK if subtle.\n'
    +'ROLE: RECEIVER (B2) wearing/using the customized product in a relaxed natural moment. Only 1 person (no Giver in this shot).\n'
    +'Describe: simple background, receiver+product hero, 2-3 feature callouts (each with a meaningful 3D icon + short label + position), ONE headline at top.\n\n'
    +'===SECTION:DETAILS===\n'
    +'Image script for Product Details closeup.\n'
    +'OUTPUT REQUIREMENTS: macro composition of the product (receiver holding/wearing it). Soft-blurred background so attention stays on details. Render EXACTLY 3 zoom-in circles (FLAT 2D circular crops with a clean thin border ring — NO glossy lens highlight, NO bevel, NO chrome rim, NO 3D-rendered glass effect; the inside of the circle IS a real photo crop of the product detail, but the ring/border styling is flat 2D modern UI) — each circle reveals a DIFFERENT detail (e.g. fabric weave, stitching seam, printed design, button or zipper, metal hardware, engraved text, edge polish). Each zoom-circle has a SHORT 2-3 word label below or beside it (e.g. "Fine Stitching", "Premium Print", "Solid Hardware"). Thin connector lines from each circle to the actual spot on the product are OK if subtle. The 3 circles are arranged around the product (not stacked, not overlapping the product itself).\n'
    +'ROLE: RECEIVER (B2) holding/wearing the product. Only 1 person.\n'
    +'Describe: macro angle, soft background, product hero, 3 zoom-in circles (each: which product detail, where the circle sits, the 2-3 word label), ONE headline at top.\n\n'
    +'===SECTION:CUSTOM_GUIDE===\n'
    +'Image script for How-to-Customize 3-step guide.\n'
    +'OUTPUT REQUIREMENTS: clean 3-panel layout, each panel uncluttered with calm background. 3 simple steps: Step 1 upload photo, Step 2 creation process, Step 3 finished product. Each step shows the action visually — at most a 2-3 word label per step (e.g. "Upload" / "We Design" / "Receive"). NO arrow spaghetti, NO icon stacking, NO long instructional text.\n'
    +'ROLE (across steps): GIVER (a DIFFERENT person from B2) doing steps 1-2 (uploading/designing the gift). Step 3: RECEIVER (B2 protagonist) receiving the finished product. GIVER and RECEIVER must have DIFFERENT faces.\n'
    +'Describe: simple background, each step visual, ONE 2-3 word label per step, the people.\n\n'
    +'---\n=== COMPETITOR INFO (USE for: marketing positioning, audience, USP framing, messaging, customer pain points, occasion ideas) ===\n'+comp+'\n\n=== SUPPLIER / PRODUCT SPECS (USE for: physical product description — exact size, material, weight, dimensions, color, finish, build details. These are FACTS about MY product, not competitor) ===\n'+(myProd||'(no supplier specs provided — use competitor data as fallback, but mark spec details as approximate)')
    +'\n\nIMPORTANT: in image scripts, when describing the PRODUCT itself (its physical look, dimensions, material, what it\'s made of), pull facts from the SUPPLIER block. When describing AUDIENCE, OCCASIONS, MARKETING ANGLE, HEADLINE TONE, USE-CASES, pull from the COMPETITOR block + review insights. Do NOT confuse the two.'
    +'\n\n🔒 SUPPLIER-SPEC INJECTION (CRITICAL — applies to EVERY image script, not just Details):\n'
    +'• Every section of the image script (USP, BEFORE_AFTER, COMPARISON, FEATURES, DETAILS, CUSTOM_GUIDE) MUST explicitly reference at least the MATERIAL and SIZE/DIMENSIONS from the SUPPLIER block. Examples:\n'
    +'  - USP image: "Receiver wearing the {material} {product} (size {size})..."\n'
    +'  - Before/After: "...holding the {size} {material} {product}..."\n'
    +'  - Comparison: "Our {material} version vs plain alternative..."\n'
    +'  - Features: "Crafted from {material}, measuring {size}..."\n'
    +'  - Details: "Close-up of the {material} surface, total size {size}..."\n'
    +'  - Custom Guide: "Step 3: Receiver holding the finished {material} {size} {product}..."\n'
    +'• If supplier block contains GSM / weight / specific dimensions / fabric type / construction detail — pull those into the scene description so the AI can render the product with accurate physical properties.\n'
    +'• These specs should appear as part of the SCENE description (not as standalone text overlay on the image) — the goal is for the AI to know what the product physically is. Do NOT render the raw spec strings ("100% polyester satin, 125 GSM, 5x78\\"") as visible text on every image — only the headline/label text appears on-image. The specs guide what the AI DRAWS.\n'
    +'• If supplier block is empty/missing → write each section with a "[SUPPLIER SPEC PLACEHOLDER — material/size]" inline so user knows to fill it.'
    +'\n\nGLOBAL TONE: clean, editorial, modern UI — premium Amazon aesthetic where the PRODUCT is the hero. PHOTOREAL scene + FLAT 2D UI overlays (NO 3D bevel typography, NO glossy 3D icons, NO chrome metallic anything). Avoid icon stacks and infographic chaos. Negative space, calm backgrounds, max 1 short headline per image. Be specific about scene props but keep them sparse.'
    +'\n\nFORBIDDEN MARKETING CLAIMS (Amazon listing policy — do NOT propose these as headline / sub-line / label / badge text in your script): "Guaranteed / 100% / Lifetime guarantee", "#1 / Best / Top-rated / World\'s best", "Always / Never fails / Foolproof / Perfect", "Fast shipping / Free shipping / Same-day delivery", "Sale / % Off / Lowest price / Hot deal", "Cure / Heals / Doctor recommended / FDA approved", and Vietnamese equivalents "đảm bảo / chắc chắn / số 1 / ship nhanh / khẳng định / tốt nhất". Use descriptive alternatives instead: "Crafted with care", "Designed for daily use", "Premium materials", "Soft, breathable cotton", "Made with attention", "Personal touch", "Loved by customers", "Built to last", "Quality you can feel".';
}

function wfGenerateScript(){
  var comp=document.getElementById('wfCompetitorInfo').value.trim();
  var myProd=document.getElementById('wfMyProductInfo').value.trim();
  if(!comp){document.getElementById('wfScriptStatus').innerHTML='<span style="color:#fca5a5">Enter competitor info first</span>';return}
  var status=document.getElementById('wfScriptStatus');
  status.innerHTML='<span style="color:#fbbf24">Generating via v98store ('+_wfProductType.toUpperCase()+')...</span>';
  document.getElementById('btnWfScript').disabled=true;
  // Clear all output panels
  for(var k in WF_SECTION_MAP){var el=document.getElementById(WF_SECTION_MAP[k]);if(el)el.value=''}

  var prompt=_wfProductType==='fba'?_wfBuildScriptPromptFBA(comp,myProd):_wfBuildScriptPromptPOD(comp,myProd);

  _wfCallV98TextAPI(prompt,function(err,text){
    document.getElementById('btnWfScript').disabled=false;
    if(err){status.innerHTML='<span style="color:#fca5a5">'+err+'</span>';return}
    _wfAutoPalette=null; // new script → re-derive palette on next image gen
    var filled=wfParseScriptSections(text);
    status.innerHTML='<span style="color:#6ee7b7">Done! '+filled+' sections generated</span>';
    // Auto-show first section with content
    var firstBtn=document.querySelector('.wfout-tab.active');
    if(firstBtn)switchWfOutTab(firstBtn);
    // B1→B2: Auto-suggest BOTH person descriptions (A + B) from audience analysis
    var promptA=document.getElementById('wfPersonPromptA');
    var promptB=document.getElementById('wfPersonPromptB');
    var audience=document.getElementById('wfOut_audience').value||'';
    var bothEmpty=promptA&&promptB&&(!promptA.value.trim()&&!promptB.value.trim());
    var eitherEmpty=promptA&&promptB&&(!promptA.value.trim()||!promptB.value.trim());
    console.log('[B1→B2] audience.length=',audience.length,'A.empty=',promptA?!promptA.value.trim():'no-el','B.empty=',promptB?!promptB.value.trim():'no-el');
    if(!audience){
      status.innerHTML='<span style="color:#fbbf24">Done — but AUDIENCE section is empty so auto-suggest persons skipped. Fill B2 manually.</span>';
    }
    if(audience&&eitherEmpty){
      status.innerHTML='<span style="color:#6ee7b7">Done! '+filled+' sections — auto-suggesting B2 persons...</span>';
      var isFBA=_wfProductType==='fba';
      var roleA=isFBA?'MAIN USER / INSTALLER (the primary protagonist who uses/installs/operates the product)':'GIFT RECEIVER (the person who receives the customized product — wears/keeps/uses it)';
      var roleB=isFBA?'BENEFICIARY / BYSTANDER (a DIFFERENT person — family member, customer, colleague in the same scene who benefits passively, does NOT touch the product)':'GIFT GIVER (a DIFFERENT person — partner/friend/family who presents the gift, stands beside the receiver)';
      var dualPrompt='Based on this target audience analysis, suggest TWO DIFFERENT person descriptions for Amazon listing images.\n\n'
        +'PERSON A — '+roleA+'\n'
        +'PERSON B — '+roleB+'\n\n'
        +'CRITICAL REQUIREMENTS:\n'
        +'1. BOTH Person A and Person B MUST be WHITE / CAUCASIAN AMERICAN. This is a fixed requirement — do NOT choose any other ethnicity. White American man or white American woman only.\n'
        +'2. They must still be CLEARLY DIFFERENT people — differ on AT LEAST 2 of: age, gender, body type, hair color/style (e.g., A = 35yo white man with brown hair; B = 28yo white woman with blond hair).\n'
        +'3. Be explicit and specific — state age, gender, body type, hair color/texture, eye color, expression, clothing, pose, setting. Keep ethnicity = white/Caucasian American throughout.\n'
        +'4. Use the demographics from the audience analysis (age ranges, gender split, region, work style) to pick realistic WHITE American personas. Draw from the audience for age/gender/lifestyle cues — but keep ethnicity fixed to white American.\n\n'
        +'Output EXACTLY in this format, nothing else:\n'
        +'===PERSON_A===\n<2-3 sentences: white/Caucasian American, age, gender, body type, hair + eye color, expression, clothing, pose, setting>\n===PERSON_B===\n<2-3 sentences for a DIFFERENT white American — different age/gender/hair — from Person A>\n\n'
        +'Audience analysis:\n'+audience;
      _wfCallV98TextAPI(dualPrompt,function(e2,suggestion){
        if(e2){
          console.warn('[B1→B2] auto-suggest API error:',e2);
          status.innerHTML='<span style="color:#fbbf24">Done — auto-suggest persons FAILED ('+e2+'). Fill B2 manually.</span>';
          return;
        }
        if(!suggestion){
          console.warn('[B1→B2] auto-suggest returned empty');
          status.innerHTML='<span style="color:#fbbf24">Done — auto-suggest returned no text. Fill B2 manually.</span>';
          return;
        }
        // Tolerant regex: accepts "===PERSON_A===", "===PERSON A===", "**Person A:**", "Person A:"
        var rxA=/(?:===\s*PERSON[_\s]*A\s*===|\*\*\s*Person\s*A\s*[:.]?\s*\*\*|\bPerson\s*A\s*[:\-])\s*([\s\S]*?)(?=(?:===\s*PERSON[_\s]*B\s*===|\*\*\s*Person\s*B\s*[:.]?\s*\*\*|\bPerson\s*B\s*[:\-])|$)/i;
        var rxB=/(?:===\s*PERSON[_\s]*B\s*===|\*\*\s*Person\s*B\s*[:.]?\s*\*\*|\bPerson\s*B\s*[:\-])\s*([\s\S]*)$/i;
        var mA=suggestion.match(rxA);
        var mB=suggestion.match(rxB);
        var filledA=false,filledB=false;
        if(mA&&promptA&&!promptA.value.trim()){
          promptA.value=mA[1].trim().replace(/^\*+|\*+$/g,'').trim();
          promptA.style.borderColor='#a78bfa';
          setTimeout(function(){promptA.style.borderColor='#334155'},3000);
          filledA=true;
        }
        if(mB&&promptB&&!promptB.value.trim()){
          promptB.value=mB[1].trim().replace(/^\*+|\*+$/g,'').trim();
          promptB.style.borderColor='#fbbf24';
          setTimeout(function(){promptB.style.borderColor='#334155'},3000);
          filledB=true;
        }
        console.log('[B1→B2] auto-suggest result: A=',filledA,'B=',filledB,'rawLen=',suggestion.length);
        if(filledA||filledB){
          status.innerHTML='<span style="color:#6ee7b7">Done — '+filled+' sections + B2 persons auto-filled ('+(filledA?'A':'')+(filledA&&filledB?'+':'')+(filledB?'B':'')+')</span>';
        }else{
          // Fallback: model didn't follow format. Dump first half into A, second half into B.
          console.warn('[B1→B2] regex did not match. Raw response head:',suggestion.substring(0,300));
          var half=Math.floor(suggestion.length/2);
          if(promptA&&!promptA.value.trim()){
            promptA.value=suggestion.substring(0,half).trim();
            promptA.style.borderColor='#fbbf24';
          }
          if(promptB&&!promptB.value.trim()){
            promptB.value=suggestion.substring(half).trim();
            promptB.style.borderColor='#fbbf24';
          }
          status.innerHTML='<span style="color:#fbbf24">Done — auto-suggest filled B2 (model didn\'t follow expected format, content split 50/50 — review &amp; edit before generating).</span>';
        }
      });
    }
  });
}

// Cache of auto-derived headline palette per session (cleared on Reset / new product)
var _wfAutoPalette=null;

// Pick ONE deterministic palette for this listing set.
// Priority: user-typed B3 input → cached auto-derived (from B1 STYLE section) → ''
function _wfResolveHeadlinePalette(){
  var userPalette='';
  try{
    var el=document.getElementById('wfHeadlineColors');
    if(el)userPalette=(el.value||'').trim();
  }catch(e){}
  if(userPalette)return userPalette;

  // Auto-derive ONCE from script STYLE section (cached across all calls in this session)
  if(_wfAutoPalette)return _wfAutoPalette;
  try{
    var scriptEl=document.getElementById('wfScriptInput');
    var raw=scriptEl?scriptEl.value:'';
    if(raw){
      // PRIORITY 1: explicit HEADLINE_HEX_GRADIENT line — 3 hex codes (deterministic, no drift)
      var hexLine=raw.match(/HEADLINE_HEX_GRADIENT[^\n]*?:\s*([^\n]+)/i);
      if(hexLine&&hexLine[1]){
        var hexes=hexLine[1].match(/#[0-9A-Fa-f]{6}/g);
        if(hexes&&hexes.length>=2){
          // Take first 3 hex codes
          var picked=hexes.slice(0,3).join(' → ');
          _wfAutoPalette=picked;
          return picked;
        }
      }
      // PRIORITY 2: any 3+ hex codes anywhere in STYLE section
      var m=raw.match(/===\s*SECTION:\s*STYLE\s*===\s*([\s\S]*?)(?:===\s*SECTION:|$)/i);
      if(m&&m[1]){
        var styleText=m[1].trim();
        var allHex=styleText.match(/#[0-9A-Fa-f]{6}/g);
        if(allHex&&allHex.length>=2){
          var pickedAny=allHex.slice(0,3).join(' → ');
          _wfAutoPalette=pickedAny;
          return pickedAny;
        }
        // PRIORITY 3: text description (least reliable — image model may interpret loosely)
        var lines=styleText.split(/\n+/).filter(function(x){return x.trim().length>0&&!/HEADLINE_HEX_GRADIENT/i.test(x)}).slice(0,2);
        var derived=lines.join(' | ').replace(/\s+/g,' ').trim();
        derived=derived.replace(/(?:tông\s*màu[^:]*:|phong\s*cách[^:]*:|color\s*tone[^:]*:|visual\s*style[^:]*:|color\s*palette[^:]*:|style[^:]*:)/gi,'').trim();
        if(derived&&derived.length>=8&&derived.length<=400){
          _wfAutoPalette=derived;
          return derived;
        }
      }
    }
  }catch(e){}
  return '';
}

// ============ Text color rules (gradient / B&W) shared by B5 + A+ ============
function _wfGradientRule(){
  var userPalette=_wfResolveHeadlinePalette();
  if(userPalette){
    return [
      '',
      '=== MANDATORY HEADLINE COLOR RULE — LOCKED PALETTE ===',
      'COLOR INSTRUCTION (NOT TEXT CONTENT): the MAIN HEADLINE and all LARGE display-size text in this image must be FILLED with this palette as a multi-color linear gradient:',
      '   palette = '+userPalette,
      '',
      'CRITICAL — DO NOT RENDER THE PALETTE STRING ITSELF AS VISIBLE TEXT IN THE IMAGE.',
      'The hex codes / color names above are COLOR FILL INSTRUCTIONS for the AI generator. They are NOT part of the headline wording. The headline TEXT CONTENT comes ONLY from the headline copy specified in the user\'s prompt (e.g. "BRING YOUR MEMORIES TO LIFE", "GRADUATION MONEY HOLDER"). Do NOT print "#1E3A8A", "→", "navy", "gold accents", or any other palette token inside the rendered text.',
      '',
      'Application:',
      '• Apply as a multi-color linear gradient across the letters (top→bottom or diagonal).',
      '• If only single colors are listed (e.g. "navy"), use that as the dominant + 1 lighter tint of the same hue.',
      '• This palette is FIXED and must be IDENTICAL across EVERY image in this listing set — same hues, same gradient stops, same direction.',
      '• Small sub-text stays in a SINGLE SOLID color from the same palette family.',
      '• Letters must remain readable against the background — add subtle outline/shadow if needed.',
      '=== END LOCKED PALETTE RULE ==='
    ].join('\n');
  }
  return [
    '',
    '=== MANDATORY HEADLINE COLOR RULE — NOT OPTIONAL ===',
    'The MAIN HEADLINE and ALL other LARGE display-size text in this image MUST be filled with a MULTI-COLOR LINEAR GRADIENT across the letters.',
    'This is a HARD REQUIREMENT. A single-color / monochrome / solid-fill headline is WRONG and must NOT be produced.',
    '',
    'PALETTE SELECTION — derive from the PRODUCT:',
    '1) Identify the product\'s dominant hue from the reference image (green powder → green; coffee bean → brown/warm; blue cosmetic jar → blue; red candle → red; natural skincare → earthy cream/beige).',
    '2) Build the gradient around that dominant hue. Use 2–3 stops, all inside the SAME hue family (or one adjacent neighbor on the color wheel) to keep brand coherence. Move from a light/vivid tint at the top to a deeper/richer shade at the bottom.',
    '3) Concrete hue-family mappings (examples — not exhaustive, adapt to the actual product):',
    '    - Matcha / green tea / herbs / leafy: light-lime → forest green → deep emerald  (e.g. #BDE85C → #2FA84F → #0E5D2E)',
    '    - Coffee / cocoa / chocolate / wood: amber-cream → caramel → espresso  (e.g. #F5D8A7 → #B4712B → #3B1F0E)',
    '    - Berry / wine / rose: blush-pink → magenta → deep burgundy  (e.g. #FFB5C8 → #C0297E → #4B0C28)',
    '    - Ocean / aqua / mint cosmetic: pale aqua → teal → deep navy  (e.g. #A8F0E2 → #2BD1FC → #1E3A8A)',
    '    - Citrus / turmeric / honey: pale yellow → marigold → burnt orange  (e.g. #FFF1A0 → #FFB347 → #C1461B)',
    '    - Lavender / floral / skincare: pale lilac → violet → deep purple  (e.g. #E0CDF5 → #A855F7 → #4B2594)',
    '    - Neutral/earthy (beige, oatmeal, clay): ivory → warm sand → clay-brown  (e.g. #F3E8D4 → #C9A06B → #6B3F1D)',
    '    - If product is multi-color or pure white/clear: pick the hue of its LABEL or of the hero scene element, not white.',
    '',
    'Other rules:',
    '• The transition must be VISIBLE inside each letter — top of a letter and bottom of the same letter must be noticeably different shades.',
    '• Direction: top-to-bottom preferred; diagonal or left-to-right also acceptable.',
    '• Contrast: letters must remain readable against the background — add a subtle outline or shadow if the background is busy.',
    '• Small sub-text (caption under headline, icon labels, step numbers) stays in a SINGLE SOLID color (gradient only on the big headline, not on small text).',
    '• Do NOT use an unrelated palette (e.g., do NOT put a blue/purple gradient on a green-matcha image, and do NOT put a pink gradient on a coffee image). Product hue → matching gradient family.',
    'If the scene would naturally suggest a plain brown/black/white headline, OVERRIDE that instinct and apply the product-matched gradient anyway.',
    '=== END MANDATORY GRADIENT RULE ==='
  ].join('\n');
}

function _wfBWPainRule(){
  return [
    '',
    '=== PAIN / SUFFERING FRAME — BLACK & WHITE TREATMENT ===',
    'This frame represents the pain/struggle/"before" moment. Render the ENTIRE scene in BLACK & WHITE or a DESATURATED monochrome tone (cold grey, slight blue cast allowed).',
    '• Person, environment, objects — all desaturated, no vibrant colors.',
    '• Lighting: dim, flat, low-contrast. Mood: tired, heavy, uncomfortable.',
    '• Headline + all text on this frame must ALSO be monochrome (white / grey / black) — NO gradient, NO color accent. The absence of color is the whole point of this frame.',
    '• The ONLY optional color exception: a single warm accent can be used sparingly on 1 important UI element (e.g., a red underline under the pain word) — nothing else.',
    '=== END B&W PAIN RULE ==='
  ].join('\n');
}

// Decide which color rule to append for a given image
// ctx = {isAplus, isFBA, imageType: 'usp'|'ba'|'comp'|'feat'|'detail'|'guide', aplusIdx?}
function _wfHeadlineColorRule(ctx){
  ctx=ctx||{};
  // A+ Content
  if(ctx.isAplus){
    // A+ image index 0 is the PAIN frame → B&W (applies for BOTH FBA and POD)
    if(ctx.aplusIdx===0) return _wfBWPainRule();
    return _wfGradientRule();
  }
  // B5 listing images
  // FBA USP: clean product showcase — NO gradient (user wants clean solid-color type here)
  if(ctx.isFBA && ctx.imageType==='usp') return '';
  // Before-After frame: gradient for AFTER half, but explicit B&W note for BEFORE half
  if(ctx.imageType==='ba'){
    return _wfGradientRule()
      +'\n\nBEFORE-AFTER SPECIFIC: The BEFORE half of this image represents pain/struggle and must be rendered DESATURATED / BLACK & WHITE (cold grey tone, dim lighting, text in monochrome). The AFTER half is in full color with the gradient headline rule above applying to the AFTER side\'s headline.';
  }
  return _wfGradientRule();
}

function _wfConfigSuffix(){
  var cfg=getImageConfig();
  var aspect=cfg.aspectRatio||'1:1';
  var res=cfg.resolution||'1K';
  var parts=[];
  if(aspect!=='1:1')parts.push('Aspect ratio: '+aspect);
  else parts.push('Square format (1:1 aspect ratio)');
  if(res==='2K')parts.push('High resolution 2K output');
  else if(res==='4K')parts.push('Ultra high resolution 4K output');
  parts.push('PHOTOREALISM REQUIREMENTS (CRITICAL — every person looks like a REAL DSLR photo, NOT 3D-rendered, NOT AI-smoothed): subtly visible skin pores and natural skin texture, real hair strands with light fly-aways (not plastic-smooth), natural eye reflections and catchlights, soft natural expression lines around the eyes/mouth, real fabric folds on clothing. Skin tone is HEALTHY-NATURAL: clear, fresh, well-rested — NO acne, NO red blotches, NO heavy under-eye bags, NO heavy freckles, AND ALSO NO airbrushed plastic glow. Slight natural facial asymmetry. Teeth a healthy natural white (NOT bleached-glowing, NOT yellowed). Shot on a 50mm/85mm lens at ~f/2.0 (shallow depth of field, soft bokeh, real soft natural lighting with gentle shadows — NOT studio glamour, NOT ring-light look, NOT magazine-cover retouched). ABSOLUTELY AVOID: smooth waxy plastic skin, doll-like 3D-rendered faces, CGI / Pixar / uncanny valley, glowing poreless skin, airbrushed perfection, Instagram-filter glow, mathematically symmetric features.');
  parts.push('TEXT RENDERING: Every word PERFECTLY spelled, zero typos. Use SHORT text only (2-4 words per label). FONT FAMILY: Montserrat (or a near-identical geometric humanist sans-serif if Montserrat is unavailable) — bold weight 700-900. Sharp clean letterforms with crisp corners. NOT a rounded/soft sans-serif, NOT Comic Sans, NOT a display script. Place text on solid color or high-contrast areas. Prefer icons over text. NEVER long sentences as overlay');

  // Amazon-policy: forbidden marketing claims that get listings flagged or suppressed.
  // The AI must NOT render any of these phrases or close synonyms as visible text on the image.
  parts.push('FORBIDDEN ON-IMAGE TEXT (CRITICAL — Amazon listing policy + claim-restriction rules; do NOT render any of these or close synonyms as text on the image, headline, sub-line, label, badge, sticker, or watermark):\n'
    +'• Guarantee / assurance language: "Guaranteed", "100% guarantee", "Lifetime guarantee", "Money-back guarantee", "Risk-free", "Assured", "Promise", "We promise", "Warranty" as a marketing claim (warranty info belongs in product description text, NOT on hero image).\n'
    +'• Superlative / ranking claims: "#1", "No. 1", "Number One", "Best", "Best-selling", "Top-rated", "Top seller", "Most popular", "World\'s best", "Industry-leading", "Award-winning" (unless an actual award is licensed and credited).\n'
    +'• Affirmative absolutes: "Certainly", "Definitely", "Absolutely", "Always works", "Never fails", "Foolproof", "Perfect", "Flawless", "100%".\n'
    +'• Shipping / fulfillment claims: "Fast shipping", "Free shipping", "Ships fast", "Same-day delivery", "Quick delivery", "2-day shipping", "Express shipping" (Amazon controls fulfillment — sellers cannot promise on listing image).\n'
    +'• Pricing / promo on hero image: "Sale", "% Off", "Discount", "Lowest price", "Save $XX", "Hot deal", "Limited time" as text on the main listing image (Amazon restricts on-image promo text).\n'
    +'• Health / efficacy claims: "Cure", "Heals", "Treats", "Doctor recommended", "Clinically proven", "FDA approved" (unless legally substantiated).\n'
    +'• Comparison: "Better than [brand]", any rival brand name or trademark.\n'
    +'• Vietnamese equivalents that might leak through translation: "đảm bảo", "chắc chắn", "số 1", "ship nhanh", "khẳng định", "tốt nhất" — these are auto-flagged Amazon trigger phrases. The output is English-only anyway, but the AI must not produce their English equivalents either.\n'
    +'INSTEAD use safe alternatives: "Crafted with care", "Designed for daily use", "Premium materials", "Built to last" (descriptive, not absolute), "Quality you can feel", "Loved by customers" (testimonial style without a number), "Personal touch", "Made with attention". If a customer-benefit must be conveyed, phrase it as a soft descriptive ("Soft, breathable cotton") not an absolute promise ("Guaranteed comfort").');
  return '\n\nIMPORTANT OUTPUT REQUIREMENTS: '+parts.join('. ')+'.';
}

// Compact StyleLock dành riêng cho Flow path — bỏ các đoạn giải thích dài,
// giữ rule cốt lõi để giảm crash do prompt quá dài (~1K thay vì ~5K).
function _wfStyleLockFlow(){
  var headlineColors=_wfResolveHeadlinePalette();
  var isFBA=_wfProductType==='fba';
  var lock='\n\nSTYLE LOCK: same palette, same Montserrat heavy (700-900) sharp-corner sans-serif, same icon style, same product physical scale across the full listing set. One designer, one sitting.';
  lock+='\n\nFLAT 2D UI: text + icons + pill/callout boxes are FLAT 2D solid-color (or simple flat gradient). NO 3D bevel, NO emboss, NO chrome, NO glossy shine, NO inflated balloon type, NO drop shadow under letters/icons. Pills = rounded rectangle, solid fill 90%, soft outer-glow halo (8-15px feather, accent color) — NOT drop shadow. Photographic scene keeps natural DSLR depth (bokeh, real shadows); only UI overlays are flat 2D.';
  if(isFBA){
    lock+='\n\nFBA DENSITY: info-rich. 1 headline (≤8 words, ≥8% frame height, weight 700+) + 1 sub-line (≤12 words, ≥4%). 2-4 callouts allowed, each FLAT 2D pictogram, BIG and readable. Each text string appears EXACTLY ONCE — never echo headline top+bottom. Dimensions arrows + spec table OK in Details image.';
  }else{
    lock+='\n\nPOD MINIMALISM: 40-50% breathing room, ONE focal point (product). At most 1 headline (≤7 words, ≥8% frame height, Montserrat 700-900) + 1 sub-line (≤10 words, ≥4%). High-contrast text, never faded ghost overlay. Each text string EXACTLY ONCE. Icon counts: USP 3-4, Features 2-3, Comparison 2-3 (✓/✗) + 1 center icon, Details exactly 3 zoom-circles, Before-After 0 icons, Custom_Guide 1 per step. Background clean or heavy bokeh.';
  }
  if(headlineColors){
    lock+='\n\nHEADLINE PALETTE (fill instruction, NOT text content): '+headlineColors+'. Apply to main headline letters across every image. Do NOT render the palette string as visible text.';
  }
  return lock;
}

function _wfStyleLock(){
  var styleText='';
  try{
    var scriptEl=document.getElementById('wfScriptInput');
    var raw=scriptEl?scriptEl.value:'';
    if(raw){
      var m=raw.match(/===\s*SECTION:\s*STYLE\s*===\s*([\s\S]*?)(?:===\s*SECTION:|$)/i);
      if(m&&m[1])styleText=m[1].trim();
    }
  }catch(e){}
  var headlineColors=_wfResolveHeadlinePalette();
  var lock='\n\nSTYLE LOCK (identical across EVERY image in this listing set — applies whether this image is generated alone or alongside others):\n'
    +'- SAME color palette tokens (same hues, saturation, gradient family) — do NOT introduce a new palette.\n'
    +'- SAME font family for all text overlays (same weight, same case, same letter spacing) — Montserrat (or a visually-equivalent geometric humanist sans-serif) at heavy weight (700-900). Sharp clean corners, NOT a rounded/soft sans-serif. Do NOT mix serif + sans, do NOT switch weights between images, do NOT switch to a rounded display font.\n'
    +'- SAME visual treatment: icon style (outline vs filled), border radius, shadow depth, lighting direction, gradient direction, background texture.\n'
    +'- SAME text-box treatment: same background opacity, same corner radius, same padding scale, same headline-to-body size ratio.\n'
    +'- SAME PRODUCT PHYSICAL SCALE: the product must appear at the SAME real-world size relative to person/hand/environment across ALL images in this set. If image #1 shows the product palm-sized in a hand, image #2/#3/#4 must also show it palm-sized — NOT desk-sized in one and palm-sized in another. Use camera zoom for close-ups; do NOT change the product\'s physical size relative to the human anchor.\n'
    +'- The set must look like it was designed by ONE designer in ONE sitting.'
    +'\n\nFLAT 2D AESTHETIC (REQUIRED — modern UI / editorial poster look):\n'
    +'- TEXT IS FLAT 2D: every headline, sub-line, and label is rendered as FLAT solid-color (or simple flat gradient) typography. Font family = MONTSERRAT (or a near-identical geometric humanist sans-serif if unavailable), heavy weight (700-900), sharp clean corners. NOT a rounded/soft sans-serif (no Quicksand, no Nunito, no Comfortaa). ABSOLUTELY NO 3D bevel, NO emboss, NO extrude/extruded type, NO chrome/metallic shine, NO drop-shadow under letters, NO inner-glow on letters, NO inflated balloon type, NO Pixar / Disney 3D-text style. Looks like print-poster typography or modern web headline.\n'
    +'- ICONS ARE FLAT 2D: every UI icon (USP icons, feature callout icons, comparison criterion icons, transition icon) is a CLEAN FLAT 2D pictogram — solid fill OR thin clean outline, single-tone or 2-tone at most. NO glossy 3D rendering, NO inner highlight, NO metallic gradient fill, NO bevel/emboss, NO drop shadow under the icon glyph. Modern UI icon style (Lucide / Feather / Material Symbols / Heroicons aesthetic).\n'
    +'- CALLOUTS / PILLS / TEXT BOXES — REQUIRED GLOW STYLE (reference: a white rounded square with a soft warm-gold halo emanating outward from the edge, gentle bloom 8-15px feather at 50-70% opacity, no harsh shadow, no 3D bevel, body stays clean and flat):\n'
    +'   • Container: clean rounded-corner rectangle (radius 12-20% of pill height). Body fill = solid color (white / off-white / dark navy / light cream) at 90-95% opacity. Sharp Montserrat text inside, NO 3D bevel on body, NO glossy chrome, NO emboss.\n'
    +'   • OUTER GLOW (mandatory — this is what makes the box pop): a soft halo of light bleeding outward from the rounded edge, 8-15px feather radius, accent palette color (warm gold / soft amber / brand accent depending on palette), 50-70% opacity at the edge fading smoothly to 0% at outer extent. The glow surrounds ALL 4 edges evenly, creating a luminous "lifted off the page" feeling — like the icon-tile reference image with a gentle gold bloom around a white rounded square.\n'
    +'   • Optional crisp inner border: thin 1-2px solid line in the same accent color sitting RIGHT on the rounded edge, tying the glow to the body cleanly.\n'
    +'   • The combination = flat body + glowing edge = modern UI premium feel. NO drop shadow under the box (drop shadow looks dated); USE outer glow halo INSTEAD — it radiates equally on all sides, not just below.\n'
    +'- SCENE DEPTH IS DIFFERENT FROM UI DEPTH: the PHOTOGRAPHIC SCENE itself can still have natural 3D depth (real perspective, soft DOF bokeh, real cast shadows from physical objects, real lighting) — that is photoreal scene depth, not UI styling. The product is photographed naturally with real volume and material reflections (because it IS a real object). Only the UI overlays (text, icons, pills, callouts) are FLAT 2D.\n'
    +'- COMBINED LOOK: a real DSLR-photographed scene as the background/hero, with flat 2D modern UI overlays (poster typography + flat icons + clean pills) on top.\n'
    // Density block — POD = MINIMALISM, FBA = RICH SPEC LAYOUT (info-rich keeps full product details)
    +(_wfProductType==='fba'
      ? ('\n\nRICH SPEC LAYOUT (FBA standard — keep full product info density, NOT minimalist):\n'
        +'- INFO-RICH composition expected: this is a hardware/utility product where buyers need spec details, dimensions, weight capacities, materials, and feature callouts to make a decision. Do NOT strip these out.\n'
        +'- HEADLINE + SUB-LINE: 1 strong headline (≤8 words) + 1 supporting sub-line (≤12 words). Both are FLAT 2D bold solid-color (or simple flat gradient) typography, BIG and high-contrast. NO 3D bevel, NO emboss, NO chrome.\n'
        +'- TEXT VISIBILITY (CRITICAL): every text element BIG, BOLD, HIGH-CONTRAST. Headline ≥8% frame height cap-height, weight 700+. Sub-line ≥4% frame height. Spec labels and feature callouts ≥3% frame height, with contrast separation (solid fill on contrasting background, contrast plate, or drop shadow). NEVER faded ghost overlay, NEVER blends into background, NEVER thin light-grey on light-grey.\n'
        +'- NO DUPLICATE TEXT: each text string appears EXACTLY ONCE. Never echo the headline at top AND bottom of the same image.\n'
        +'- ICONS / CALLOUTS: 2-4 callouts ALLOWED (USP image: 3-4; Features image: 3-4 pointing to product parts; Comparison: 5-6 tick/cross rows each WITH a meaning-icon; Details: 2-3 zoom-in circles). Each icon is FLAT 2D modern UI pictogram (single-tone or 2-tone, clean filled or outlined). NO glossy 3D, NO metallic gradient, NO bevel/emboss, NO drop shadow on the icon glyph itself. Icon must still be BIG and clearly readable — not tiny.\n'
        +'- DIMENSION CALLOUTS in DETAILS image: ↔ ↕ arrows showing physical dimensions OK and encouraged.\n'
        +'- SPEC INFO BOX in DETAILS image: a rectangular spec table (Model Number / Weight Capacity / Material / Color / Dimensions / Origin) is encouraged. Use bold labels + monospace values for clarity.\n'
        +'- BACKGROUND: lifestyle scene matching product use-case (workshop, garage, kitchen, bathroom, gym...). Multi-tone background OK to add depth, but the product+person hero remains clearly the main subject.\n'
        +'- LOOK: PHOTOREAL scene with natural depth/perspective (real DSLR photography of product+person, real shadows, real material reflections on the product) + FLAT 2D UI overlays (poster headline + flat icons + clean pills/callouts + clean spec table). Photo scene = dimensional; UI = flat 2D. NO 3D-bevel typography, NO glossy 3D icons, NO chrome anywhere.\n')
      : ('\n\nMINIMALISM RULE (POD products — controls QUANTITY of elements, NOT their production quality. Overrides any "infographic chaos" the script suggests, but does NOT remove 3D depth or premium polish.):\n'
        +'- BREATHING ROOM: at least 40-50% of the frame is calm negative space (clean wall, soft-blurred bokeh, plain surface, gradient sky). Do NOT fill every corner.\n'
        +'- ONE FOCAL POINT: the PRODUCT is the visual hero. Person + product together form ONE clear subject — everything else recedes (out of focus, low contrast, dimmed).\n'
        +'- MINIMAL TEXT — BUT COMPLETE MEANING: at most ONE main headline (≤7 words) + ONE supporting sub-line (≤10 words). Together they MUST convey the FULL benefit/message of the image — NOT a vague tagline. Choose words that carry weight (specific benefit + emotional hook), NOT filler. Few words, full meaning. NO paragraphs, NO walls of label text, NO bullet lists rendered onto the image. (Type stays FLAT 2D bold poster-style — see "FLAT 2D AESTHETIC" above.)\n'
        +'- TEXT VISIBILITY (CRITICAL — text must READ at thumbnail size): every text element on the image MUST be BIG, BOLD, and HIGH-CONTRAST against its background. Headline = LARGE (≥8% of frame height for the cap-height of letters), heavy weight (700-900), MONTSERRAT (geometric sans-serif with sharp corners, NOT rounded) FLAT solid-color typography. Sub-line = clearly readable (≥4% of frame height). Feature/USP labels = bold Montserrat, ≥3% frame height, with contrast separation (solid text fill in dark color on light background, OR light text on dark, OR text on a clean flat contrast plate/pill, OR a subtle text shadow / outline). NEVER faded ghost overlay text, NEVER thin light-grey on light-grey, NEVER text that blends into a busy background, NEVER 50%-opacity watermark-style text.\n'
        +'- TEXT BOX / PILL STYLING (when text sits inside a plate or pill): clean flat rounded-corner rectangle, light or dark fill 80-95% opacity. ADD A PROMINENT BORDER on the plate edge for separation: either (a) a crisp 2-3px solid border in an accent color from the palette, OR (b) a subtle soft outer glow (3-6px feather, accent-color bloom at ~40-60% opacity around the plate edge), OR both combined. The border/glow makes the plate visually POP off the photo background. Inside the plate, text stays sharp Montserrat. Optionally a thin 1px inner highlight at the top edge for crispness. The plate itself remains flat (NO 3D bevel, NO emboss, NO chrome) — only the EDGE has the glow/border accent.\n'
        +'- NO DUPLICATE TEXT: each text element (headline, sub-line, label) appears EXACTLY ONCE in the image. NEVER render the same headline at top AND bottom of the same image. NEVER repeat the same sub-line in two places. NEVER echo the headline as a watermark. If a headline appears once at the top, it does NOT also appear at the bottom (and vice-versa). Render every text string ONE TIME ONLY.\n'
        +'- ICON COUNT (per image — FLAT 2D modern UI pictograms, big and clearly readable, NEVER tiny):\n'
        +'   • USP: 3-4 USP-callout icons + 2-3 word labels (intended infographic layout, see USP section)\n'
        +'   • FEATURES: 2-3 feature-callout icons (each visually represents the feature meaning) + ≤4 word labels\n'
        +'   • COMPARISON: 2-3 criterion-icons appearing on BOTH sides (left ✓ / right ✗) + ≤4 word labels, plus 1 center transition icon (arrow / VS badge)\n'
        +'   • DETAILS: EXACTLY 3 zoom-in circles (lens-style with dimensional rim) revealing 3 different product details + 2-3 word labels\n'
        +'   • BEFORE-AFTER: 0 callout icons (keep clean — emotion + product presence is the story)\n'
        +'   • CUSTOM_GUIDE: 1 small icon per step (3 total across the 3 panels)\n'
        +'  Never sprinkle many tiny icons. Each icon present must be FLAT 2D modern UI (Lucide/Feather/Heroicons/Material aesthetic), single-tone or 2-tone, BIG and clearly readable. NO 3D rendering, NO glossy fill, NO bevel/emboss, NO drop shadow on the icon glyph.\n'
        +'- BACKGROUND: clean and uncluttered so the eye CANNOT wander away from the product. Single tone, soft gradient, or heavily out-of-focus lifestyle (deep bokeh, ≥f/2.0 feel). The background can still have DEPTH (gradient lighting, distant bokeh, atmospheric perspective) — it just isn\'t busy with objects/patterns. NO competing colors next to the product, NO secondary objects fighting for attention. If the scene is a room, blur it heavily so the product remains the only sharp element.\n'
        +'- BANNED: walls of small text, multi-colored info-box stacks, "as-seen-on" sticker rows, arrow-line spaghetti, more than 2 callout boxes, repeated headlines. — NOT BANNED: dimensional/embossed headline type, ONE prominent 3D icon, dimensional product lighting, depth-of-field bokeh, perspective floor/wall planes, soft shadows.\n'
        +'- If the script asks for "3-5 icons", reduce QUANTITY to 1-2 but make those 1-2 BIG and crisp FLAT 2D. If it asks for "feature checklist of 5-6 items", reduce to 2-3 short tick lines (each row paired with a flat 2D meaning-icon). If it asks for "zoom-in circles", use AT MOST 1 (flat 2D circular border, real photo crop inside, no 3D-rendered glass effect).\n'
        +'- The viewer\'s eye lands on the product within 1 second; the few elements that ARE present (headline, optional icon) feel premium and dimensional, not flat.'));
  if(headlineColors){
    lock+='\n\nLOCKED HEADLINE PALETTE (color instruction only — NOT text content):\n   palette = '+headlineColors+'\nUse this palette to FILL the MAIN HEADLINE letters in EVERY image in this set (same hues, same gradient stops, same direction across images). DO NOT render the palette string itself as visible text in the image — hex codes / color names above are FILL INSTRUCTIONS, not headline copy. The headline wording comes from the prompt only.';
  }
  if(styleText){
    lock+='\n\nSET STYLE REFERENCE (from the script — match exactly):\n'+styleText;
  }
  return lock;
}

// B2-specific image model (independent from cfgModelImageGen). Persisted under same IMG_CONFIG_KEY blob.
function _wfGetB2Model(){
  var el=document.getElementById('wfB2ImageGenModel');
  if(el&&el.value)return el.value;
  try{var saved=JSON.parse(localStorage.getItem(IMG_CONFIG_KEY)||'{}');if(saved.b2ImageGenModel)return saved.b2ImageGenModel;}catch(e){}
  return 'gemini-3-pro-image-preview';
}
function wfSaveB2Model(){
  try{
    var saved=JSON.parse(localStorage.getItem(IMG_CONFIG_KEY)||'{}');
    var el=document.getElementById('wfB2ImageGenModel');
    if(el)saved.b2ImageGenModel=el.value;
    localStorage.setItem(IMG_CONFIG_KEY,JSON.stringify(saved));
  }catch(e){}
}
// Restore the dropdown selection on load
(function(){
  function restore(){
    try{
      var saved=JSON.parse(localStorage.getItem(IMG_CONFIG_KEY)||'{}');
      var el=document.getElementById('wfB2ImageGenModel');
      if(el&&saved.b2ImageGenModel)el.value=saved.b2ImageGenModel;
    }catch(e){}
  }
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',restore);
  else setTimeout(restore,300);
})();

function wfGeneratePerson(role){
  role=(role==='b'||role==='B')?'b':'a';
  var R=role.toUpperCase();
  var promptEl=document.getElementById('wfPersonPrompt'+R)||document.getElementById('wfPersonPrompt');
  var prompt=promptEl?promptEl.value.trim():'';
  var statusEl=document.getElementById('wfPersonStatus'+R)||document.getElementById('wfPersonStatus');
  if(!prompt){if(statusEl)statusEl.innerHTML='<span style="color:#fca5a5">Enter person '+R+' description first</span>';return}
  var btnEl=document.getElementById('btnWfPerson'+R)||document.getElementById('btnWfPerson');
  if(statusEl)statusEl.innerHTML='<span style="color:#fbbf24">Generating '+R+'...</span>';
  if(btnEl)btnEl.disabled=true;
  // Anti-plastic: emphasize amateur, unretouched, flawed-but-real photo
  var antiPlasticPrompt='🔒 GAZE LOCK — READ FIRST 🔒\n'
    +'The subject MUST look STRAIGHT INTO THE CAMERA — direct frontal eye contact with the viewer. Both eyes fully visible, pupils centered, engaged with the lens. NEVER profile / side-view / 3-quarter looking-away / down-cast / eyes-closed / glancing-off-frame. This is a hero portrait composition with the person facing the camera. Non-negotiable.\n\n'
    +'Raw unretouched RAW photo (NOT AI-generated, NOT stock photo, NOT CGI). Subject: '+prompt+' — looking straight at the camera.\n\n'
    +'CAMERA/LIGHTING: Shot on a good iPhone / mirrorless camera with natural light. Soft window light, ambient indoor light, gentle shadows. Candid unposed feel, NOT studio glamour. Person remains face-on to camera even though the moment is candid.\n\n'
    +'SKIN REALISM (HEALTHY-NATURAL, NOT BLEMISHED): Subtly visible pores and gentle skin texture variation. CLEAR healthy skin tone — even, fresh, well-rested. NO acne, NO pimples, NO breakouts, NO red blotches, NO dark eye-bags, NO heavy freckles, NO scars. The face simply looks like a real person with healthy skin — naturally lit, NOT airbrushed plastic and NOT artificially flawed. Tiny fine expression lines around eyes/mouth are OK. No retouching, no filters.\n\n'
    +'HAIR: Natural hair with subtle individual strands visible, lightly tousled / lived-in (not stiffly styled, not messy).\n\n'
    +'FACIAL FEATURES: Slight natural asymmetry — real human face, not a mathematically perfect 3D model. Features pleasant and warm, NOT idealized magazine-cover.\n\n'
    +'EXPRESSION & GAZE: Eyes look STRAIGHT INTO THE CAMERA — direct, confident eye contact with the viewer (hero/portrait composition). Pupils centered, both eyes engaged with the lens. NOT looking away, NOT looking down, NOT eyes-closed. Natural mouth shape, teeth a healthy natural white (NOT bleached-glow, NOT yellowed). Authentic warmth.\n\n'
    +'CLOTHING: Real fabric, slight natural folds (not crisply ironed, not crumpled).\n\n'
    +'ABSOLUTELY AVOID: (a) plastic look — smooth waxy skin, glowing teeth, airbrushed, CGI, rendered, doll-like, uncanny valley, magazine-cover idealism, Instagram filter; AND (b) over-aged / unhealthy look — visible acne, pimples, red blotches, heavy under-eye bags, deep wrinkles for a young person, sallow/sickly tone. Aim for the healthy clear-skin sweet spot in between.\n\n'
    +'Output: single subject photo, no text overlays, no graphics, no watermarks.';
  // Use the B2-specific model selected in the dropdown (default: gemini-3-pro-image-preview)
  var b2Model=_wfGetB2Model();
  var modelLabel=b2Model.indexOf('seedream')===0?('Seedream '+b2Model.replace(/^seedream-(\d)-(\d).*$/,'$1.$2')):
                  b2Model.indexOf('gemini-3-pro')===0?'Nano Banana Pro':
                  b2Model.indexOf('gemini')===0?'Gemini Native':
                  b2Model.indexOf('imagen')===0?'Imagen 4':
                  b2Model.indexOf('gpt-image')===0?'GPT Image':
                  b2Model;
  _wfCallImageAPI(antiPlasticPrompt+_wfConfigSuffix(),function(err,dataUrl){
    if(btnEl)btnEl.disabled=false;
    if(err){if(statusEl)statusEl.innerHTML='<span style="color:#fca5a5">'+err+'</span>';return}
    var prev=document.getElementById('wfPersonPreview'+R)||document.getElementById('wfPersonPreview');
    var ph=document.getElementById('wfPersonPlaceholder'+R)||document.getElementById('wfPersonPlaceholder');
    if(ph)ph.style.display='none';
    if(prev){
      var existing=prev.querySelector('img');
      if(existing)existing.remove();
      var img=document.createElement('img');
      img.src=dataUrl;img.style.cssText='width:100%;height:100%;object-fit:contain';
      prev.appendChild(img);
    }
    _wfResizeImage(dataUrl,1024,function(r){
      if(role==='b')_wfPersonBDataUrl=r;
      else _wfPersonADataUrl=r;
    });
    if(statusEl)statusEl.innerHTML='<span style="color:#6ee7b7">'+R+' generated ('+modelLabel+')!</span>';
  },null,b2Model,{forceResolution:'1K',quality:'medium'});
}

function wfGenerateProduct(){
  var promptEl=document.getElementById('wfProductPrompt');
  var prompt=promptEl?promptEl.value.trim():'';
  if(!prompt){document.getElementById('wfProductStatus').innerHTML='<span style="color:#fca5a5">Enter product prompt first</span>';return}
  var status=document.getElementById('wfProductStatus');
  status.innerHTML='<span style="color:#fbbf24">Generating product image...</span>';
  document.getElementById('btnWfProduct').disabled=true;
  // B3: ALWAYS product-only image (no person, no background scene)
  var productPrompt=prompt+'\n\nCRITICAL: Generate ONLY the product itself on a clean white background. NO people, NO lifestyle scene, NO props. Product must fill >85% of the frame. This is for the Amazon MAIN listing image.';
  _wfCallImageAPI(productPrompt+_wfConfigSuffix(),function(err,dataUrl){
    document.getElementById('btnWfProduct').disabled=false;
    if(err){status.innerHTML='<span style="color:#fca5a5">'+err+'</span>';return}
    var prev=document.getElementById('wfProductPreview');
    var ph=document.getElementById('wfProductPlaceholder');
    if(ph)ph.style.display='none';
    var existing=prev.querySelector('img');
    if(existing)existing.remove();
    var img=document.createElement('img');
    img.src=dataUrl;img.style.cssText='width:100%;height:100%;object-fit:contain';
    prev.appendChild(img);
    _wfProductDataUrl=dataUrl; // Save for B5
    status.innerHTML='<span style="color:#6ee7b7">Product image generated!</span>';
  });
}

function wfGenerateProductFromCompetitor(){
  if(!_wfCompetitorMainImage){
    document.getElementById('wfProductStatus').innerHTML='<span style="color:#fca5a5">No competitor image — scrape Amazon/Etsy link in B1 first</span>';
    return;
  }
  var status=document.getElementById('wfProductStatus');
  status.innerHTML='<span style="color:#fbbf24">Fetching competitor image + generating...</span>';
  var btn=document.getElementById('btnWfGenFromComp');
  if(btn){btn.disabled=true;btn.style.opacity='0.6'}
  // Fetch competitor image through server proxy (to avoid CORS)
  fetch(B+'/api/proxy_image?url='+encodeURIComponent(_wfCompetitorMainImage))
  .then(function(r){return r.json()})
  .then(function(data){
    if(!data.ok){
      status.innerHTML='<span style="color:#fca5a5">'+(data.error||'Failed to fetch image')+'</span>';
      if(btn){btn.disabled=false;btn.style.opacity='1'}
      return;
    }
    var compDataUrl=data.dataUrl;
    var userPromptEl=document.getElementById('wfProductPrompt');
    var userPrompt=userPromptEl?userPromptEl.value.trim():'';
    var basePrompt=userPrompt||'Same product category as competitor but our unique version';
    var prompt='REFERENCE IMAGE: This is a COMPETITOR product image. Use it for INSPIRATION ONLY — match the product category, style angle, and presentation, but create OUR OWN DIFFERENT version with unique design/colors/details.\n\n'
      +basePrompt
      +'\n\nCRITICAL OUTPUT: ONLY our product on clean white background. NO people, NO lifestyle scene. Product fills >85% of frame. DIFFERENT from competitor but same category.';
    _wfCallImageAPI(prompt+_wfConfigSuffix(),function(err,dataUrl){
      if(btn){btn.disabled=false;btn.style.opacity='1'}
      if(err){status.innerHTML='<span style="color:#fca5a5">'+err+'</span>';return}
      var prev=document.getElementById('wfProductPreview');
      var ph=document.getElementById('wfProductPlaceholder');
      if(ph)ph.style.display='none';
      var existing=prev.querySelector('img');
      if(existing)existing.remove();
      var img=document.createElement('img');
      img.src=dataUrl;img.style.cssText='width:100%;height:100%;object-fit:contain';
      prev.appendChild(img);
      _wfProductDataUrl=dataUrl;
      status.innerHTML='<span style="color:#6ee7b7">Product generated from competitor reference!</span>';
    },[compDataUrl]);
  })
  .catch(function(e){
    status.innerHTML='<span style="color:#fca5a5">Error: '+(e&&e.message||e)+'</span>';
    if(btn){btn.disabled=false;btn.style.opacity='1'}
  });
}

function wfGeneratePrompts(){
  var script=document.getElementById('wfScriptInput').value.trim();
  if(!script){document.getElementById('wfPromptsStatus').innerHTML='<span style="color:#fca5a5">Enter/load script first</span>';return}
  var status=document.getElementById('wfPromptsStatus');
  status.innerHTML='<span style="color:#fbbf24">Generating prompts via v98store ('+_wfProductType.toUpperCase()+')...</span>';
  document.getElementById('btnWfPrompts').disabled=true;

  var consistencyRule='CRITICAL CONSISTENCY ACROSS ALL 6 IMAGES:\n'
    +'- EVERY prompt MUST explicitly include the EXACT product description (model name, shape, color, key design features) pulled from the script\'s MAIN/USP sections. This ensures every AI-generated image shows the SAME physical product.\n'
    +'- EVERY prompt MUST specify the SAME color palette tokens (e.g. "navy + white + gold accents", "warm beige + cream + soft gold") taken from the script\'s STYLE section — do NOT vary the palette between images.\n'
    +'- EVERY prompt MUST specify the SAME visual style tokens (e.g. "photoreal lifestyle scene + flat 2D modern UI overlays", "soft cinematic lighting") — do NOT vary style between images.\n'
    +'- EVERY prompt MUST specify the SAME font family — Montserrat (geometric sans-serif, heavy weight 700-900, sharp clean corners — NOT rounded). Text styling visually identical across the entire set.\n'
    +'- The B2 Person A face reference will be attached at generation time; the prompts must describe the main protagonist ONLY as "the referenced main protagonist" (do NOT re-describe their face, let the reference image handle it).\n'
    +'- When Person B is in the scene, describe them by ROLE (receiver/giver/beneficiary) only — do NOT re-describe their face, let reference image handle it.\n\n';

  var rulesPOD=consistencyRule+'CRITICAL RULES FOR ALL PROMPTS (POD/personalized):\n'
    +'1. ALL images: LIFESTYLE BACKGROUND matching product category. NEVER plain/white backgrounds.\n'
    +'2. ALL images: 3D layout with clear depth/perspective. Bring the product close via camera framing (zoom/crop), NOT by enlarging the product — preserve its real-world size relative to the person/hand/environment (a pillow stays pillow-sized, a mug stays mug-sized, a keychain stays keychain-sized).\n'
    +'3. ALL images: Use clean transition/conversion icons with highlight effects.\n'
    +'4. ALL images: Text must be bold, easy to read, with contrast against background.\n'
    +'5. Product shape MUST stay EXACTLY the same across all images.\n'
    +'6. ROLES: GIFT RECEIVER (B2 protagonist, same face) wears/keeps the customized product. GIFT GIVER (a DIFFERENT person, different face) presents the gift or smiles alongside in some scenes. When 2 people appear in same scene, faces MUST be clearly different.\n'
    +'7. COMPARISON: LEFT = the typical NON-CUSTOM SUBSTITUTE that shoppers settle for (plain/blank generic version, NOT a branded competitor) — optionally a different person on the left looking unimpressed. RIGHT = OUR custom product (RECEIVER B2 with it, vibrant).\n'
    +'8. BEFORE-AFTER: BEFORE = same RECEIVER looking SAD WITHOUT product. AFTER = same RECEIVER looking HAPPY WITH product (optionally GIVER giving it to them). Dramatic emotion contrast.\n'
    +'9. CUSTOM_GUIDE: Steps 1-2 show GIVER (different face) uploading/designing. Step 3 shows RECEIVER (B2) receiving the finished gift.\n\n';

  var rulesFBA=consistencyRule+'CRITICAL RULES FOR ALL PROMPTS (FBA/standard product):\n'
    +'1. 3D layout with clear depth/perspective — bring the product close via camera framing (zoom/crop), NOT by enlarging the product. Preserve the product\'s real-world size relative to the person/hand/furniture/environment. Lifestyle background matching product category.\n'
    +'2. Product shape MUST stay EXACTLY the same across all images.\n'
    +'3. ROLES in FBA scenes: INSTALLER/TECHNICIAN, USER, BENEFICIARY/BYSTANDER. The B2 reference = MAIN protagonist (usually the USER). Supporting people (installer assistant, beneficiaries, family) are DIFFERENT people with DIFFERENT faces — NOT the B2 reference.\n'
    +'4. When multiple people appear in same scene (e.g., Features with installer + beneficiary), all faces MUST be clearly different.\n'
    +'5. Main image: pure white background, >85% frame, product only (exception — no person).\n'
    +'6. USP / Details: usually just the B2 USER interacting with product alone.\n'
    +'7. Features: can show INSTALLER (B2) plus 1-2 BENEFICIARIES (different faces) in same space.\n'
    +'8. Before-After: Before = B2 USER looking SAD/frustrated WITHOUT product. After = SAME B2 USER looking HAPPY WITH product solving problem.\n'
    +'9. Comparison: our side = B2 USER with our product (vibrant). Competitor side = DIFFERENT person (or no person) with generic product (dull).\n'
    +'10. Custom_Guide: installation steps with B2 as INSTALLER going through each step.\n'
    +'11. Text bold, short (max 4 words per label), zero typos, large Montserrat (geometric sans-serif, sharp corners — NOT rounded).\n'
    +'12. Avoid Amazon-restricted words: cure, treat, prevent, 100% effective, eco-friendly, best-selling, FDA approved, money-back guarantee, amazing, miracle, etc.\n'
    +'13. CRITICAL LANGUAGE: ALL on-image text (headlines, labels, sub-text, icon text, captions) MUST be in ENGLISH. No Vietnamese, no other languages on the final image.\n\n';

  var rules=_wfProductType==='fba'?rulesFBA:rulesPOD;
  var prompt='Based on this image script, generate detailed image generation prompts for 6 listing image types. Output ONLY the prompts separated by "---SPLIT---" in this exact order: USP, Before-After, Comparison, Features/Benefits, Product Details, Custom Guide.\n\n'
    +rules
    +'Image script:\n'+script;
  _wfCallV98TextAPI(prompt,function(err,text){
    document.getElementById('btnWfPrompts').disabled=false;
    if(err){status.innerHTML='<span style="color:#fca5a5">'+err+'</span>';return}
    var parts=text.split(/---SPLIT---|={3,}|-{3,}(?:\s*\n)/);
    var ids=['wfPrompt_usp','wfPrompt_ba','wfPrompt_comp','wfPrompt_feat','wfPrompt_detail','wfPrompt_guide'];
    for(var i=0;i<ids.length&&i<parts.length;i++){
      var el=document.getElementById(ids[i]);
      if(el)el.value=parts[i].trim();
    }
    status.innerHTML='<span style="color:#6ee7b7">Prompts generated!</span>';
  });
}

// Copy current B4 listing prompts into the 6 A+ base textareas, following WF_APLUS_B4_MAP.
// Only overwrites empty A+ slots so user edits are preserved.
function wfAutofillAplusBasePrompts(){
  var map=WF_APLUS_B4_MAP||[];
  var filled=0,skipped=0;
  for(var i=0;i<map.length;i++){
    var ta=document.getElementById('wfAplusBasePrompt_'+i);
    if(!ta)continue;
    if(ta.value.trim()){skipped++;continue}
    var key=map[i].key;
    if(!key)continue;
    var src=document.getElementById('wfPrompt_'+key);
    var val=src?src.value.trim():'';
    if(val){ta.value=val;filled++;}
  }
  var status=document.getElementById('wfPromptsStatus');
  if(status)status.innerHTML='<span style="color:#6ee7b7">A+ autofilled: '+filled+' slot(s)'+(skipped?', '+skipped+' kept (already edited)':'')+'</span>';
  // If full-preview panel is open, refresh it so user sees the change immediately
  var panel=document.getElementById('wfAplusFullPreviewPanelB4');
  if(panel && panel.style.display!=='none')wfRefreshAplusFullPreviewB4();
}

// Compute the FULL merged A+ prompt for each slot (base + slot rules + narrative
// + size + text rules + headline gradient + ref prefix) and write it directly
// into the 6 A+ B4 textareas, replacing whatever the user had there.
// After this, _wfAplusPrompt will detect the size marker and use the textarea
// content as-is (so the user can freely edit the merged result).
// Strip the legacy "⚠️ NO PRODUCT REFERENCE IMAGE PROVIDED ⚠️" block from any
// A+ textarea content that was built before this warning was excluded from A+.
// Preserves user edits — only removes the exact warning block + its trailing blank lines.
function _wfStripNoRefWarningFromAplusTextareas(){
  var pattern=/⚠️ NO PRODUCT REFERENCE IMAGE PROVIDED ⚠️\n[\s\S]*?Do NOT default to a generic "cake topper" or "frame" or "card" if the prompt mentions a different product\.\n*/;
  var ids=['wfAplusBasePrompt_0','wfAplusBasePrompt_1','wfAplusBasePrompt_2','wfAplusBasePrompt_3','wfAplusBasePrompt_4','wfAplusBasePrompt_5',
           'wfAplusBasePromptMob_0','wfAplusBasePromptMob_1','wfAplusBasePromptMob_2','wfAplusBasePromptMob_3','wfAplusBasePromptMob_4','wfAplusBasePromptMob_5'];
  var stripped=0;
  ids.forEach(function(id){
    var ta=document.getElementById(id);
    if(!ta||!ta.value)return;
    if(pattern.test(ta.value)){
      ta.value=ta.value.replace(pattern,'');
      stripped++;
    }
  });
  return stripped;
}

function wfBuildFullAplusPrompts(opts){
  var preserveEdited=!!(opts&&opts.preserveEdited);
  var filledDesk=0,filledMob=0,skippedDesk=0,skippedMob=0;
  for(var i=0;i<6;i++){
    // Desktop
    var taDesk=document.getElementById('wfAplusBasePrompt_'+i);
    if(taDesk){
      var existingDesk=taDesk.value.trim();
      if(preserveEdited && existingDesk && existingDesk.indexOf(_WF_APLUS_FULL_MARKER)>=0){skippedDesk++;}
      else{
        var freshDesk='';
        try{freshDesk=_wfComputeAplusPromptFresh(i,'desk','');}
        catch(e){freshDesk='[Error building desktop prompt: '+(e&&e.message||e)+']';}
        taDesk.value=freshDesk;
        filledDesk++;
      }
    }
    // Mobile
    var taMob=document.getElementById('wfAplusBasePromptMob_'+i);
    if(taMob){
      var existingMob=taMob.value.trim();
      if(preserveEdited && existingMob && existingMob.indexOf(_WF_APLUS_FULL_MARKER)>=0){skippedMob++;}
      else{
        var freshMob='';
        try{freshMob=_wfComputeAplusPromptFresh(i,'mob','');}
        catch(e){freshMob='[Error building mobile prompt: '+(e&&e.message||e)+']';}
        taMob.value=freshMob;
        filledMob++;
      }
    }
  }
  var status=document.getElementById('wfPromptsStatus');
  if(status){
    var parts=['Built '+filledDesk+' desk + '+filledMob+' mob'];
    if(skippedDesk||skippedMob)parts.push(skippedDesk+'/'+skippedMob+' preserved');
    status.innerHTML='<span style="color:#6ee7b7">A+ full prompts: '+parts.join(', ')+'</span>';
  }
  // Refresh any open B5 previews
  for(var j=0;j<6;j++){
    try{_wfRefreshAplusFullPreview(j,'desk')}catch(e){}
  }
}

// Tracks the size currently shown in the B4 full-A+-prompt preview panel
var _wfAplusFullPreviewSizeB4='desk';

// Toggle the B4 "Full A+ Prompts" preview panel
function wfToggleAplusFullPreviewB4(){
  var panel=document.getElementById('wfAplusFullPreviewPanelB4');
  var refreshBtn=document.getElementById('btnWfAplusFullPreviewRefresh');
  var toggleBtn=document.getElementById('btnWfAplusFullPreviewToggle');
  if(!panel)return;
  var willOpen=panel.style.display==='none';
  panel.style.display=willOpen?'block':'none';
  if(refreshBtn)refreshBtn.style.display=willOpen?'':'none';
  if(toggleBtn)toggleBtn.textContent=willOpen?'Hide Full Prompts':'Show Full Prompts';
  if(willOpen)wfRefreshAplusFullPreviewB4();
}

// Switch desktop / mobile size in the B4 full preview panel and refresh
function wfSetAplusFullPreviewSizeB4(size){
  if(size!=='desk'&&size!=='mob')return;
  _wfAplusFullPreviewSizeB4=size;
  // Update button styles
  var btns=document.querySelectorAll('button[data-aplus-b4-size]');
  btns.forEach(function(b){
    var active=b.getAttribute('data-aplus-b4-size')===size;
    b.style.background=active?'#fbbf24':'#1e293b';
    b.style.color=active?'#0f172a':'#94a3b8';
    b.style.border=active?'none':'1px solid #475569';
    b.style.fontWeight=active?'700':'normal';
  });
  wfRefreshAplusFullPreviewB4();
}

// Rebuild the B4 full A+ prompt preview list — one read-only block per slot.
function wfRefreshAplusFullPreviewB4(){
  var list=document.getElementById('wfAplusFullPreviewListB4');
  if(!list)return;
  var size=_wfAplusFullPreviewSizeB4||'desk';
  var map=(typeof WF_APLUS_B4_MAP!=='undefined')?WF_APLUS_B4_MAP:[
    {name:'Pain'},{name:'Solution_Functions'},{name:'Paradise_Benefits'},
    {name:'Close-up_Details'},{name:'Installation_Guide'},{name:'Warranty_Care'}
  ];
  var slotTitles=['1. Pain','2. Solution + Functions','3. Paradise (Benefits)','4. Close-up Details','5. Installation Guide','6. Warranty / Care'];
  var html='';
  for(var i=0;i<map.length;i++){
    var fullPrompt='';
    try{fullPrompt=_wfAplusPrompt(i,size)||'';}
    catch(e){fullPrompt='[Error: '+(e&&e.message||e)+']';}
    var charCount=fullPrompt.length;
    html+='<div style="margin-bottom:8px;padding:6px 8px;background:#0f172a;border:1px solid #334155;border-radius:4px">'
      +'<div style="display:flex;align-items:center;gap:6px;margin-bottom:3px;flex-wrap:wrap">'
      +'<span style="font-size:9px;font-weight:700;color:#fbbf24;text-transform:uppercase">'+slotTitles[i]+'</span>'
      +'<span style="font-size:8px;color:#64748b">'+charCount.toLocaleString()+' chars</span>'
      +'<span style="flex:1"></span>'
      +'<button type="button" data-aplus-b4-copy="'+i+'" style="background:#1e293b;color:#6ee7b7;border:1px solid #475569;padding:2px 7px;border-radius:3px;font-size:9px;cursor:pointer">Copy</button>'
      +'</div>'
      +'<textarea readonly id="wfAplusFullPromptB4_'+i+'" rows="6" style="width:100%;background:#020617;border:1px solid #334155;color:#cbd5e1;padding:6px 8px;border-radius:3px;font-size:9px;resize:vertical;font-family:Consolas,\'Fira Code\',monospace;line-height:1.45"></textarea>'
      +'</div>';
  }
  list.innerHTML=html;
  // Populate textareas (avoids HTML-escaping issues)
  for(var j=0;j<map.length;j++){
    var ta=document.getElementById('wfAplusFullPromptB4_'+j);
    if(!ta)continue;
    try{ta.value=_wfAplusPrompt(j,size)||'';}
    catch(e){ta.value='[Error: '+(e&&e.message||e)+']';}
  }
  // Wire copy buttons
  var copyBtns=list.querySelectorAll('button[data-aplus-b4-copy]');
  copyBtns.forEach(function(b){
    b.addEventListener('click',function(){
      var idx=parseInt(b.getAttribute('data-aplus-b4-copy'),10);
      var ta=document.getElementById('wfAplusFullPromptB4_'+idx);
      if(!ta)return;
      ta.select();
      try{navigator.clipboard.writeText(ta.value)}catch(e){document.execCommand('copy')}
      var orig=b.textContent;b.textContent='Copied!';
      setTimeout(function(){b.textContent=orig},1200);
    });
  });
}

// ═══════════════════════════════════════════════════════════════
// B4 VIDEO SCRIPT GENERATOR — multi-scene cinematic, for Flow Veo
// ═══════════════════════════════════════════════════════════════
// Output format (matches the user's reference template):
//   SCENE 1 (0-4s): <setting + character + camera + lighting + action>
//   SCENE 2 (4-8s): <...>
//   ...
//   SCENE N: <...>
//   Style: <cinematic style + color grade + camera>
//   Audio: <music + voiceover direction>
//
// Each scene must be SELF-CONTAINED (so it can be pasted into Flow as a
// standalone video-gen prompt). Subject continuity is enforced by referring
// to "the same protagonist" — Flow attaches the B2 person image as ref.

var _WF_VIDEO_STYLES={
  'warm-lifestyle':{
    name:'Warm Cinematic Lifestyle',
    lookFeel:'warm cinematic lifestyle, shallow depth of field, smooth handheld camera movement, photorealistic skin and fabric textures, soft natural color grade, golden-hour-leaning warm tones, gentle film-grain texture',
    audio:'gentle uplifting acoustic guitar instrumental, soft strings swell on emotional beats, no harsh sound effects',
  },
  'bright-ugc':{
    name:'Bright UGC / iPhone candid',
    lookFeel:'bright candid UGC, shot-on-iPhone aesthetic, natural daylight, slight handheld jitter, true-to-life color (NOT graded), high realism — looks like a real customer recorded it in their home/yard',
    audio:'trending light pop instrumental, upbeat tempo, modern and clean — fits Instagram Reels / TikTok feel',
  },
  'dramatic-cinematic':{
    name:'Dramatic Cinematic (golden hour)',
    lookFeel:'dramatic cinematic look, anamorphic lens character, deep contrast, rich shadows, golden-hour rim light, slow purposeful camera moves (dolly-in, slight push), teal-and-orange color grade',
    audio:'cinematic piano intro building to soft strings, emotional swell at the reveal beat, no voiceover unless requested',
  },
  'emotional-gift':{
    name:'Emotional Gift (POD)',
    lookFeel:'soft warm domestic interior, morning window light, intimate close-ups on hands/eyes, photorealistic emotional micro-expressions, slow handheld push-ins on reaction shots',
    audio:'tender solo piano with subtle strings, slowly building, peaks on the receiver-reaction moment, intentionally tear-jerker but tasteful',
  },
  'product-demo':{
    name:'Product Demo (FBA, infomercial)',
    lookFeel:'clean bright demo lighting, slight cinematic depth, crisp macro shots of product details, smooth slider/dolly moves, ultra-realistic textures, infomercial-style clarity but elevated quality (not cheesy)',
    audio:'upbeat instrumental track, optional clear English voiceover highlighting key benefits, light whoosh transitions between scenes',
  },
};

function wfClearVideoScript(){
  var ta=document.getElementById('wfVideoScript');if(ta)ta.value='';
  var st=document.getElementById('wfVideoScriptStatus');if(st)st.innerHTML='';
}

function wfCopyVideoScript(){
  var ta=document.getElementById('wfVideoScript');
  if(!ta||!ta.value.trim())return;
  navigator.clipboard.writeText(ta.value).then(function(){
    var st=document.getElementById('wfVideoScriptStatus');
    if(st)st.innerHTML='<span style="color:#6ee7b7">📋 Copied full script</span>';
  });
}

function wfCopyVideoScene(n){
  var ta=document.getElementById('wfVideoScript');
  if(!ta||!ta.value.trim())return;
  var text=ta.value;
  // Match "SCENE N (...)" through to either next "SCENE M (" or "Style:" / "Audio:" or end
  var rx=new RegExp('SCENE\\s+'+n+'\\s*\\([^)]*\\)[\\s\\S]*?(?=SCENE\\s+\\d+\\s*\\(|Style\\s*:|Audio\\s*:|$)','i');
  var m=text.match(rx);
  if(!m){
    var st=document.getElementById('wfVideoScriptStatus');
    if(st)st.innerHTML='<span style="color:#fca5a5">Scene '+n+' not found in script</span>';
    return;
  }
  // Append the global Style + Audio block so the scene prompt is self-contained
  var tail='';
  var styleM=text.match(/Style\s*:[\s\S]*?(?=Audio\s*:|$)/i);
  var audioM=text.match(/Audio\s*:[\s\S]*$/i);
  if(styleM)tail+='\n\n'+styleM[0].trim();
  if(audioM)tail+='\n'+audioM[0].trim();
  navigator.clipboard.writeText(m[0].trim()+tail).then(function(){
    var st=document.getElementById('wfVideoScriptStatus');
    if(st)st.innerHTML='<span style="color:#6ee7b7">📋 Copied Scene '+n+' (+ style/audio)</span>';
  });
}

function _wfGetVideoContext(){
  // Pull every relevant input from B1→B4 so the LLM has full context.
  function val(id){var el=document.getElementById(id);return el?(el.value||'').trim():'';}
  var ctx={
    productType:_wfProductType||'pod',
    audience:val('wfOut_audience'),
    mainScript:val('wfOut_main'),
    usp:val('wfOut_usp'),
    ba:val('wfOut_ba'),
    feat:val('wfOut_feat'),
    detail:val('wfOut_detail'),
    style:val('wfOut_style'),
    details:val('wfOut_details'),
    heavenHell:val('wfOut_heaven_hell'),
    personA:val('wfPersonPromptA'),
    personB:val('wfPersonPromptB'),
    product:val('wfProductPrompt'),
    productSize:val('wfProductSize'),
    imgUsp:val('wfPrompt_usp'),
    imgBa:val('wfPrompt_ba'),
    imgFeat:val('wfPrompt_feat'),
    imgDetail:val('wfPrompt_detail'),
    imgGuide:val('wfPrompt_guide'),
    scriptInput:val('wfScriptInput'),
  };
  // Reference image fingerprints (just flag presence — don't dump base64)
  ctx.hasPersonA=!!_wfPersonADataUrl;
  ctx.hasPersonB=!!_wfPersonBDataUrl;
  ctx.hasProduct=!!_wfProductDataUrl;
  return ctx;
}

function wfGenerateVideoScript(){
  var status=document.getElementById('wfVideoScriptStatus');
  function setStatus(html){if(status)status.innerHTML=html}

  var ctx=_wfGetVideoContext();

  // Required minimum: main script OR image-script input (we need SOMETHING to describe the product/scenes)
  if(!ctx.mainScript&&!ctx.scriptInput&&!ctx.imgUsp){
    setStatus('<span style="color:#fca5a5">Cần ít nhất MAIN script (B1) hoặc image script (B4) — chạy B1 trước.</span>');
    return;
  }
  if(!ctx.personA&&!ctx.personB){
    setStatus('<span style="color:#fca5a5">B2: cần ít nhất 1 person description.</span>');
    return;
  }

  var scenes=parseInt(document.getElementById('wfVideoScenes').value,10)||4;
  var sec=parseInt(document.getElementById('wfVideoSecPerScene').value,10)||4;
  var styleKey=document.getElementById('wfVideoStyle').value||'warm-lifestyle';
  var aspect=document.getElementById('wfVideoAspect').value||'16:9';
  var voMode=document.getElementById('wfVideoVO').value||'none';
  var preset=_WF_VIDEO_STYLES[styleKey]||_WF_VIDEO_STYLES['warm-lifestyle'];

  // Compute scene timestamps
  var stamps=[];
  for(var i=0;i<scenes;i++){
    var t1=i*sec;var t2=(i+1)*sec;
    stamps.push('SCENE '+(i+1)+' ('+t1+'-'+t2+'s)');
  }

  var voInstruction='';
  if(voMode==='none')voInstruction='NO voiceover. Communicate emotion through visual story + music only. ON-SCREEN TEXT only appears in the FINAL scene (text overlay reveals key benefit + brand line).';
  else if(voMode==='vo-en')voInstruction='Include a SHORT English voiceover (1 sentence per scene MAX, 4-7 words each). VO must be benefit-driven, not narrative. Add a final tagline VO in last scene.';
  else voInstruction='NO voiceover. Use ON-SCREEN TEXT overlays in 2-3 scenes (max 5 words per overlay, bold sans-serif). Final scene has the CTA text.';

  var isFBA=ctx.productType==='fba';
  var roleA=isFBA?'MAIN USER / INSTALLER':'GIFT RECEIVER';
  var roleB=isFBA?'BENEFICIARY / BYSTANDER':'GIFT GIVER';
  var hasB=!!ctx.personB;

  // Compress context into a single brief
  function nz(label,v){return v?('### '+label+'\n'+v+'\n\n'):''}
  var contextBrief=''
    +nz('PRODUCT TYPE',ctx.productType.toUpperCase()+(isFBA?' (FBA — standard product, main user demonstrates)':' (POD — personalized product, gift scenario)'))
    +nz('TARGET AUDIENCE',ctx.audience)
    +nz('MAIN SCRIPT (B1)',ctx.mainScript)
    +nz('USP SCRIPT (B1)',ctx.usp)
    +nz('BEFORE-AFTER SCRIPT (B1)',ctx.ba)
    +nz('FEATURES SCRIPT (B1)',ctx.feat)
    +nz('PRODUCT DETAILS (B1)',ctx.detail||ctx.details)
    +nz('HEAVEN-vs-HELL EMOTIONAL CORE (B1)',ctx.heavenHell)
    +nz('STYLE TOKENS (B1)',ctx.style)
    +nz('PRODUCT DESCRIPTION (B3 prompt)',ctx.product)
    +nz('PRODUCT REAL-WORLD SIZE',ctx.productSize)
    +nz('PERSON A — '+roleA+' (B2)',ctx.personA)
    +(hasB?nz('PERSON B — '+roleB+' (B2)',ctx.personB):'')
    +nz('IMAGE-PROMPT — USP (B4)',ctx.imgUsp)
    +nz('IMAGE-PROMPT — BEFORE/AFTER (B4)',ctx.imgBa)
    +nz('IMAGE-PROMPT — FEATURES (B4)',ctx.imgFeat)
    +nz('IMAGE-PROMPT — DETAIL (B4)',ctx.imgDetail)
    +nz('IMAGE-PROMPT — CUSTOM_GUIDE (B4)',ctx.imgGuide);

  // Reference-image notes for Flow attachment
  var refNote='';
  if(ctx.hasProduct||ctx.hasPersonA||ctx.hasPersonB){
    refNote='REFERENCE IMAGES that will be attached when this script runs on Flow Veo:\n';
    if(ctx.hasProduct)refNote+='- Product photo (ground truth — generated video MUST preserve product shape/color/branding pixel-accurate).\n';
    if(ctx.hasPersonA)refNote+='- Person A face photo ('+roleA+' — same identity throughout EVERY scene).\n';
    if(ctx.hasPersonB)refNote+='- Person B face photo ('+roleB+' — same identity throughout, CLEARLY DIFFERENT face from A).\n';
    refNote+='\nSo when writing scene descriptions, refer to subjects as "the referenced '+roleA.toLowerCase()+'", "the referenced product", etc. Do NOT re-describe their physical features — let the reference images carry that.\n\n';
  }

  // The TEMPLATE — based on the user's exact reference example
  var template=''
    +'You are an Amazon listing-video director. Write a '+scenes+'-scene cinematic short ('+(scenes*sec)+'s total, '+sec+'s per scene, '+aspect+' aspect) that sells the product through STORY + EMOTION, not feature dump.\n\n'
    +'═══════════════════════════════════════════════════════════════\n'
    +'OUTPUT FORMAT — FOLLOW EXACTLY (the consumer pipeline parses on these headers):\n'
    +'═══════════════════════════════════════════════════════════════\n'
    +stamps.map(function(s,i){return s+': <one paragraph: subject + setting + lighting + camera move + action + emotional beat'+(i===scenes-1?' + on-screen text overlay':'')+'>'}).join('\n')+'\n\n'
    +'Style: <one sentence describing the OVERALL visual style applied across all scenes (color grade, lens character, camera language, realism level)>\n'
    +'Audio: <one sentence describing music + audio direction across the full video>\n\n'
    +'═══════════════════════════════════════════════════════════════\n'
    +'SCENE-WRITING RULES (apply to EVERY scene):\n'
    +'═══════════════════════════════════════════════════════════════\n'
    +'1. EACH SCENE = ONE PARAGRAPH, 40-80 words. Pack: WHO (subject + role) → WHERE (setting/background with specific props) → LIGHT (light source + quality + direction) → CAMERA (lens length + camera move: push-in / pull-back / handheld / slider / static / pan) → ACTION (what the subject is doing, second-by-second) → EMOTION (specific micro-expression: "soft smile", "tears of joy", "eyes widen", etc.).\n'
    +'2. SUBJECT CONSISTENCY: the SAME protagonist (Person A — '+roleA+') appears in '+(scenes>=3?'EVERY scene':'most scenes')+'. '+(hasB?'Person B ('+roleB+') may appear in 1-2 scenes — when both are on screen, they must have CLEARLY DIFFERENT faces.':'No second character unless the script calls for crowd/background actors.')+'\n'
    +'3. PRODUCT CONSISTENCY: the product appears IDENTICAL across scenes — same shape, color, branding, personalization. NEVER swap the product into a similar-but-different category.\n'
    +'4. PRODUCT VISIBILITY: the product is the visual anchor in '+(scenes>=4?'at least 3 scenes':'at least 2 scenes')+'. Camera framing should make the product clear and sharp, not background filler.\n'
    +'5. EMOTIONAL ARC: scene 1 sets up the situation, the middle scenes deliver the reveal/transformation, the FINAL scene closes with the product hero shot + on-screen text reveal (headline + sub-line).\n'
    +'6. CAMERA LANGUAGE: vary between scenes (a static close-up, a slow push-in, a handheld follow, a clean flat-lay) so the cut feels dynamic — but ALWAYS smooth and intentional, NEVER shaky-cam chaos.\n'
    +'7. LIGHTING SPECIFICITY: name the SOURCE (window light, golden-hour rim, kitchen overhead, garage work-light) and QUALITY (soft / hard, warm / cool, directional).\n'
    +'8. EMOTIONAL MICRO-DETAILS: write specific facial cues ("eyes widen", "soft smile spreads", "slight tears of joy", "genuine laugh", "focused attention") — not generic "happy".\n'
    +'9. NO TEXT OVERLAYS IN MIDDLE SCENES unless explicitly using voiceover-text mode. Text overlay belongs in the FINAL scene only (headline + sub-line).\n'
    +'10. SELF-CONTAINED: each scene paragraph must stand on its own — paste-able into Flow Veo as a single video-gen prompt without context from other scenes.\n\n'
    +'STYLE LINE — must describe: '+preset.lookFeel+'.\n\n'
    +'AUDIO LINE — must describe: '+preset.audio+'. '+voInstruction+'\n\n'
    +'═══════════════════════════════════════════════════════════════\n'
    +'STORY ARC GUIDANCE for THIS product ('+(isFBA?'FBA':'POD')+'):\n'
    +'═══════════════════════════════════════════════════════════════\n'
    +(isFBA
      ?'• Scene 1: BEFORE — protagonist faces the pain point WITHOUT the product (frustration / inconvenience). Establish the problem.\n'
       +'• Middle scenes: SOLUTION — protagonist USES/INSTALLS/OPERATES the product. Show the mechanism + clear benefit moment.\n'
       +'• Final scene: RESULT — protagonist enjoys the OUTCOME (problem solved, life improved). Product hero shot + text overlay with key benefit + tagline.\n'
      :'• Scene 1: SETUP — gift moment beginning (wrapping, anticipation, the receiver/giver scenario).\n'
       +'• Middle scenes: REVEAL — receiver discovers the personalization (their name / photo / inside joke on the product). PEAK EMOTIONAL BEAT happens here.\n'
       +'• Final scene: CELEBRATE — the customized product in its natural use context (worn / displayed / hugged) + clean text overlay reveal: "PERSONALIZE WITH ___" + tagline like "THE PERFECT ___ GIFT".\n')+'\n'
    +'═══════════════════════════════════════════════════════════════\n'
    +'CONTEXT (use this to ground every scene in the real product / audience / character):\n'
    +'═══════════════════════════════════════════════════════════════\n\n'
    +refNote
    +contextBrief
    +'═══════════════════════════════════════════════════════════════\n'
    +'OUTPUT NOW. Format strictly as specified. No preamble, no markdown headers, no bullet points — just SCENE 1 (0-'+sec+'s): ... then SCENE 2 ... etc., then "Style: ..." then "Audio: ...". Nothing else.\n';

  setStatus('<span style="color:#fbbf24">Generating '+scenes+'-scene script ('+preset.name+', '+(scenes*sec)+'s, '+aspect+')…</span>');
  var btn=document.getElementById('btnWfVideoScript');
  if(btn)btn.disabled=true;
  _wfCallTextAPI(template,function(err,text){
    if(btn)btn.disabled=false;
    if(err){setStatus('<span style="color:#fca5a5">'+err+'</span>');return}
    if(!text||!text.trim()){setStatus('<span style="color:#fca5a5">Empty output</span>');return}
    var ta=document.getElementById('wfVideoScript');
    if(ta)ta.value=text.trim();
    setStatus('<span style="color:#6ee7b7">✓ Generated '+scenes+' scenes ('+(scenes*sec)+'s, '+preset.name+')</span>');
  });
}

// ═══════════════════════════════════════════════════════════════
// B3.5 PRODUCT VARIANTS — generate N variants on Flow extension
// ═══════════════════════════════════════════════════════════════
// Reuses the extension's PUSH_PROMPTS API:
//   inputImages = [product]              ← attached as ref for every variant
//   refPrompts  = []                     ← no pre-gen needed
//   prompts     = [N variant prompts]    ← each gets product ref attached
// Flow Phase 4 then submits each variant prompt with product attached → N
// downloads into the extension's zecom-swap/ folder.

var _WF_VARIANT_AXES={
  idea:{
    label:'Fresh Ideas (POD) — same product, brand new design concept',
    isIdeation:true,
    rule:'',
    defaultAxis:'',
  },
  color:{
    label:'Color variants',
    rule:'Each variant changes ONLY the BASE COLOR / COLORWAY of the product. Preserve the EXACT same shape, silhouette, parts, dimensions, branding, personalization area, finish texture, photography style, lighting, background. ONLY the body color (and where appropriate, secondary accent colors) shifts between variants.',
    defaultAxis:'1) warm cream/ivory, 2) deep navy blue, 3) forest green, 4) burgundy red, 5) charcoal black, 6) blush pink, 7) mustard yellow, 8) sage green',
  },
  design:{
    label:'Art-style variants (same idea, different art style)',
    rule:'Each variant changes ONLY the ART STYLE of the printed artwork on the personalization area, while keeping the SAME design IDEA/THEME. Preserve the EXACT same base product (shape, silhouette, material, color, dimensions, branding, photography style, lighting, background). ONLY the art-style of the printed artwork in the customization zone shifts between variants.',
    defaultAxis:'1) minimalist line-art, 2) vintage retro illustration, 3) watercolor, 4) bold geometric, 5) photo-realistic, 6) modern flat cartoon, 7) hand-drawn calligraphy, 8) art-deco gold-accent',
  },
  personalization:{
    label:'Personalization variants',
    rule:'Each variant shows a DIFFERENT personalization placeholder (different name, different photo placeholder, different inside-joke text/symbol) on the SAME product. Preserve the EXACT same base product, photography style, lighting, background. ONLY the personalized text/photo area changes.',
    defaultAxis:'1) name "Sarah" + heart symbol, 2) name "Michael" + paw print, 3) "BEST DAD EVER" big text, 4) family of 4 cartoon avatars + names, 5) wedding date "06.15.2024" + initials, 6) pet name "Luna" + dog silhouette, 7) "GRANDMA" + 3 grandkid names, 8) photo placeholder with rounded frame',
  },
  angle:{
    label:'Angle variants',
    rule:'Each variant shows the SAME product from a DIFFERENT camera angle. Preserve the EXACT same product (shape, color, design, personalization), SAME lighting setup, SAME background. ONLY the camera angle / perspective changes between variants.',
    defaultAxis:'1) straight-on front view, 2) 3/4 angle from left, 3) 3/4 angle from right, 4) side profile, 5) top-down flat-lay, 6) low-angle hero shot looking up, 7) close-up macro of personalization detail, 8) back view',
  },
  hero:{
    label:'Hero shots (clean isolated)',
    rule:'Each variant is a CLEAN PROFESSIONAL HERO SHOT of the product on a pure WHITE background (suitable for Amazon main listing image, fills >85% of frame, no people, no props, no scene). Preserve the EXACT same product. Variants differ in: lighting setup, soft shadow direction, subtle reflection style, micro-angle. ALL variants are pristine catalog-quality.',
    defaultAxis:'1) soft studio light from top-left + soft drop shadow below, 2) dramatic side light from right + long shadow, 3) flat even overhead light + minimal shadow, 4) backlit rim light + glow, 5) gradient white-to-light-grey background, 6) reflective glossy floor mirror, 7) suspended floating with no shadow, 8) slight tilt with light from above',
  },
  lifestyle:{
    label:'Lifestyle context variants',
    rule:'Each variant shows the SAME product in a DIFFERENT LIFESTYLE CONTEXT / SCENE. Preserve the EXACT same product (shape, color, design, personalization). NO PEOPLE in the frame (or only hands/limbs at the edge) — the product is the hero, the scene is the supporting context. Vary: setting, props, ambient mood, time-of-day lighting.',
    defaultAxis:'1) wooden farmhouse kitchen counter with morning coffee, 2) cozy living-room sofa with throw blanket, 3) outdoor garden table with flowers, 4) office desk with laptop and notebook, 5) gift-wrapped on bedside table with morning light, 6) bedroom dresser with jewelry tray, 7) farmhouse dining table set for breakfast, 8) Christmas-tree foreground with wrapping paper',
  },
  material:{
    label:'Material / finish variants',
    rule:'Each variant changes ONLY the MATERIAL or SURFACE FINISH of the product. Preserve the EXACT same shape, silhouette, design, branding, photography style, lighting, background. ONLY the material/finish shifts between variants.',
    defaultAxis:'1) matte cotton fabric, 2) glossy ceramic, 3) brushed metal, 4) natural wood grain, 5) soft velvet plush, 6) clear acrylic, 7) leather embossed, 8) recycled kraft paper',
  },
  custom:{
    label:'Custom',
    rule:'Variants follow the user-provided axis description below. Each variant differs ONLY along that axis — preserve every other product attribute (shape, color/design where not the axis, photography, lighting, background) IDENTICALLY across variants.',
    defaultAxis:'',
  },
};

function wfUpdateVariantAxisHint(){
  var sel=document.getElementById('wfVariantAxis');
  var input=document.getElementById('wfVariantAxisInput');
  var lbl=document.getElementById('wfVariantAxisInputLabel');
  if(!sel||!input)return;
  var hints={
    idea:{label:'Idea hint (optional)',ph:"Bỏ trống để AI tự brainstorm. Hoặc gợi ý niche: 'dad gifts: fishing, BBQ, coffee, golf' / 'pet memorial' / 'mom occupations: nurse, teacher, mom-boss'"},
    design:{label:'Art-style list',ph:"VD: 'minimalist line-art, vintage retro, watercolor, bold geometric, photo-realistic'"},
    personalization:{label:'Personalization list',ph:"VD: 'name+heart, family of 4+names, wedding date+initials, pet name+silhouette'"},
    color:{label:'Color list',ph:"VD: 'cream, navy, forest green, burgundy, charcoal, blush'"},
    angle:{label:'Angle list',ph:"VD: 'front, 3/4 left, side, top-down, low-angle hero'"},
    hero:{label:'Hero-shot lighting list',ph:"Bỏ trống dùng default 8 lighting setups, hoặc tự viết"},
    lifestyle:{label:'Lifestyle scene list',ph:"VD: 'farmhouse kitchen, cozy sofa, garden table, office desk, gift on bedside'"},
    material:{label:'Material list',ph:"VD: 'cotton, ceramic, brushed metal, wood, velvet, acrylic'"},
    custom:{label:'Custom axis (required)',ph:"Mô tả CHÍNH XÁC axis muốn vary. VD: 'season vibe: spring pastel, summer beach, autumn rustic, winter snow'"},
  };
  var v=sel.value;
  var h=hints[v]||hints.idea;
  if(lbl)lbl.textContent=h.label;
  input.placeholder=h.ph;
}
// Run once on load to sync hint with default axis
if(document.readyState==='loading'){document.addEventListener('DOMContentLoaded',function(){setTimeout(wfUpdateVariantAxisHint,100)});}else{setTimeout(wfUpdateVariantAxisHint,100);}

function wfGenerateVariantPrompts(){
  var st=document.getElementById('wfVariantStatus');
  function setStatus(html){if(st)st.innerHTML=html}

  if(!_wfProductDataUrl){
    setStatus('<span style="color:#fca5a5">B3: upload hoặc generate product image trước đã.</span>');
    return;
  }
  var axisKey=document.getElementById('wfVariantAxis').value||'idea';
  var count=parseInt(document.getElementById('wfVariantCount').value,10)||4;
  var userAxis=(document.getElementById('wfVariantAxisInput').value||'').trim();
  var axis=_WF_VARIANT_AXES[axisKey]||_WF_VARIANT_AXES.idea;
  if(axisKey==='custom'&&!userAxis){
    setStatus('<span style="color:#fca5a5">Custom axis: nhập axis input.</span>');
    return;
  }

  var productCtx=(document.getElementById('wfProductPrompt')||{}).value||'';
  var productSize=(document.getElementById('wfProductSize')||{}).value||'';
  var audience=(document.getElementById('wfOut_audience')||{}).value||'';
  var mainScript=(document.getElementById('wfOut_main')||{}).value||'';
  var isFBA=_wfProductType==='fba';

  var occasionLock=((document.getElementById('wfVariantOccasion')||{}).value||'').trim();
  var noFaceEl=document.getElementById('wfVariantNoFace');
  var noFaceMode=!!(noFaceEl&&noFaceEl.checked);
  var prompt;
  if(axis.isIdeation){
    prompt=_wfAppendVariantHeaders(_wfBuildIdeationVariantPrompt(count,userAxis,productCtx,productSize,audience,mainScript,occasionLock,noFaceMode),count);
  }else{
    var axisDesc=userAxis||axis.defaultAxis;
    prompt=_wfBuildStandardVariantPrompt(count,axis,axisDesc,productCtx,productSize,isFBA);
  }

  var lockBadge=(axis.isIdeation&&occasionLock)?' 🔒 occasion="'+occasionLock+'"':'';
  var noFaceBadge=(axis.isIdeation&&noFaceMode)?' 🎨 no-face':'';
  setStatus('<span style="color:#fbbf24">'+(axis.isIdeation?'Brainstorming':'Generating')+' '+count+' '+(axis.isIdeation?'fresh ideas':'variant prompts')+lockBadge+noFaceBadge+'…</span>');
  var btn=document.getElementById('btnWfVariantPrompts');
  if(btn)btn.disabled=true;
  _wfCallTextAPI(prompt,function(err,text){
    if(btn)btn.disabled=false;
    if(err){setStatus('<span style="color:#fca5a5">'+err+'</span>');return}
    if(!text||!text.trim()){setStatus('<span style="color:#fca5a5">Empty output</span>');return}
    var parsed=_wfParseVariantPrompts(text,count);
    if(parsed.length<count){
      setStatus('<span style="color:#fbbf24">⚠️ Got '+parsed.length+'/'+count+' variants — review below</span>');
    }else{
      setStatus('<span style="color:#6ee7b7">✓ '+parsed.length+' '+(axis.isIdeation?'fresh idea prompts':'variant prompts')+' ready — review then click "Send to Flow"</span>');
    }
    _wfRenderVariantPrompts(parsed,count);
  });
}

function _wfBuildStandardVariantPrompt(count,axis,axisDesc,productCtx,productSize,isFBA){
  var p=''
    +'You are a product photography prompt writer for Amazon listings. The user has a product (reference image will be attached at generation time). Write '+count+' distinct VARIANT prompts that all show the SAME PRODUCT but vary along ONE axis.\n\n'
    +'═══════════════════════════════════════════════════════════════\n'
    +'VARIATION AXIS: '+axis.label+'\n'
    +'═══════════════════════════════════════════════════════════════\n'
    +axis.rule+'\n\n'
    +'Specific axis values for these '+count+' variants:\n'+axisDesc+'\n\n'
    +(count<8?'(Use the first '+count+' values from the list. Skip the rest.)\n\n':'')
    +'═══════════════════════════════════════════════════════════════\n'
    +'PRODUCT CONTEXT (from B3):\n'
    +'═══════════════════════════════════════════════════════════════\n'
    +(productCtx?productCtx+'\n\n':'(no description — rely on the attached reference image)\n\n')
    +(productSize?'Real-world size: '+productSize+'\n\n':'')
    +'═══════════════════════════════════════════════════════════════\n'
    +'STRICT WRITING RULES (apply to EVERY variant prompt):\n'
    +'═══════════════════════════════════════════════════════════════\n'
    +'1. Each variant prompt = 1 paragraph, 40-80 words.\n'
    +'2. START every prompt with this exact phrase: "Same product as the reference image, ".\n'
    +'3. State the specific variation for this variant (per the axis values above) in the FIRST clause.\n'
    +'4. Specify product framing: product fills ~70-85% of frame, sharp focus, '+(isFBA?'professional catalog quality':'lifestyle-but-clean quality')+'.\n'
    +'5. Lock photography parameters identically across all variants — same lens, lighting style, background style, color grade — UNLESS the axis is "Hero shots" or "Lifestyle".\n'
    +'6. Preserve PRODUCT IDENTITY: same overall shape, silhouette, dimensions, parts, branding location, personalization area location. Use phrase "preserve the exact same product shape, silhouette, parts, and branding from the reference".\n'
    +'7. NO people in the frame (unless axis is lifestyle and a hand/body part is part of the scene context). Product is the hero.\n'
    +'8. NO on-image text overlays. Pure product photography.\n'
    +'9. END every prompt with: "Photoreal, '+(isFBA?'studio catalog quality':'natural soft lighting')+', no text overlays, no watermarks."\n\n'
    +'═══════════════════════════════════════════════════════════════\n'
    +'OUTPUT FORMAT (the consumer pipeline parses on the headers):\n'
    +'═══════════════════════════════════════════════════════════════\n';
  for(var i=1;i<=count;i++){
    p+='VARIANT '+i+': <one paragraph as specified above>\n';
  }
  p+='\nOutput ONLY the variants in the format above. No preamble, no markdown, no commentary.\n';
  return p;
}

// IDEATION variant — POD design composer.
// Each variant = a COMPLETE PRINTED LAYOUT (headline + decorative icons +
// face-cutout integration + name placeholder), NOT just "artwork swap".
// Matches the actual POD design pattern (e.g. custom aprons / tees / mugs):
// every SKU has the same physical product but a fresh themed composition.
function _wfBuildIdeationVariantPrompt(count,userHint,productCtx,productSize,audience,mainScript,occasionLock,noFaceMode){
  var hasLock=!!(occasionLock&&occasionLock.trim());
  if(noFaceMode)return _wfBuildIdeationVariantPromptNoFace(count,userHint,productCtx,productSize,audience,mainScript,occasionLock);
  var hintBlock=userHint
    ?'USER HINT — steer ideas toward this direction:\n'+userHint+'\n\n'
    :(hasLock
      ?'(No user hint — explore '+count+' DIFFERENT recipients / hobbies / emotional angles ALL within the locked occasion above. Maximise spread along those axes.)\n\n'
      :'(No user hint — explore '+count+' DIFFERENT micro-niches / occasions / buyer personas. Maximise spread; do not cluster around one theme.)\n\n');

  var lockBlock='';
  if(hasLock){
    lockBlock=''
      +'═══════════════════════════════════════════════════════════════\n'
      +'🔒 OCCASION LOCK — HARD CONSTRAINT (overrides any conflict below):\n'
      +'═══════════════════════════════════════════════════════════════\n'
      +'EVERY single variant MUST target this exact occasion: "'+occasionLock+'".\n'
      +'• Do NOT generate variants for other occasions (no Christmas if the lock is Father\'s Day, no anniversary if the lock is Mother\'s Day, etc.).\n'
      +'• All headlines, taglines, decorative elements, color cues, and stamp/badge copy must read coherently as a "'+occasionLock+'" product.\n'
      +'• If the user hint or product context mentions a different occasion, IGNORE that occasion mention and stick to "'+occasionLock+'".\n'
      +'• Spread VARIANTS along these axes ONLY: recipient + hobby/identity hook + headline-style + emotional angle. NOT occasion.\n\n';
  }

  var contextBlock='';
  if(productCtx)contextBlock+='### B3 PRODUCT DESCRIPTION\n'+productCtx+'\n\n';
  if(productSize)contextBlock+='### REAL-WORLD SIZE\n'+productSize+'\n\n';
  if(audience)contextBlock+='### CURRENT AUDIENCE (B1) — use as a HINT only; ideas may target ADJACENT audiences'+(hasLock?' (but stay within the locked occasion)':'')+'\n'+audience+'\n\n';
  if(mainScript)contextBlock+='### CURRENT MAIN SCRIPT (B1) — the EXISTING idea. Generate DIFFERENT ideas, do not duplicate.\n'+mainScript+'\n\n';

  return ''
    +'You are a Print-on-Demand (POD) DESIGN COMPOSER. The user has a customizable POD product (reference image attached). Brainstorm '+count+' completely different DESIGN LAYOUTS that all sit on the same physical product, each as a different SKU targeting a different niche / occasion / buyer persona.\n\n'
    +'Each variant is NOT just "different artwork" — it is a COMPLETE COMPOSITIONAL LAYOUT (headline typography + thematic icon decorations + face-cutout integration + personalized name placeholder). Think like a POD designer who ships 30 themed designs a month on the same blank product.\n\n'
    +'═══════════════════════════════════════════════════════════════\n'
    +'STEP 1 — KEEP (from reference image, STRICT pixel-faithful):\n'
    +'═══════════════════════════════════════════════════════════════\n'
    +'• Product CATEGORY and physical STRUCTURE: e.g. apron with adjustable neck strap + two waist ties / pillow shape+seams / mug body+handle / acrylic standee+base / t-shirt cut.\n'
    +'• SHAPE / SILHOUETTE / DIMENSIONS / parts: pixel-faithful to reference.\n'
    +'• BASE COLOR + material/finish: e.g. if reference is a black cotton apron, every variant stays a black cotton apron — never swap base color or fabric.\n'
    +'• Print-area LOCATION + boundary: the printable zone exists in the same place; only the CONTENT inside it changes.\n'
    +'• Photography quality: clean studio product shot on white background, product fills ~70-85% of frame, sharp focus, soft natural shadow.\n\n'
    +'═══════════════════════════════════════════════════════════════\n'
    +'STEP 2 — REPLACE (the whole point — each variant a fresh idea):\n'
    +'═══════════════════════════════════════════════════════════════\n'
    +'Each variant must compose a COMPLETE design layout with these zones:\n\n'
    +'  ▸ TOP ZONE — HEADLINE / TAGLINE\n'
    +'      Big display typography (1-6 words). Vintage serif, distressed display, bold sans, handlettered script — pick what matches the theme.\n'
    +'      Sub-line below in smaller typography (3-8 words) for tone-setting (e.g. "THE MAN THE MYTH THE LEGEND", "OFFICIALLY CERTIFIED ___").\n'
    +'      Example styles: chunky serif distressed gold, bold handlettered white, vintage circus serif, modern condensed sans, classic varsity, country western, gothic blackletter, retro-wave neon.\n\n'
    +'  ▸ MIDDLE ZONE — FACE-CUTOUT WITH THEMATIC PROP\n'
    +'      THE signature POD trick: the buyer\'s face photo is dropped into the design with a thematic PROP HAT/MASK/FRAME that matches the theme.\n'
    +'      Examples by theme:\n'
    +'        • BBQ/grill → face inside a circular grill with crown / cowboy hat on face / chef hat / smoke + flame illustrations around\n'
    +'        • Romance → chef hat or apron props + lipstick kisses + hearts around face\n'
    +'        • Fishing → bucket hat / fishing hat on face + bass silhouette + lure illustrations\n'
    +'        • Coffee → barista cap or mug-as-helmet + coffee bean wreath\n'
    +'        • Construction → hard hat + tool icons\n'
    +'        • Gardening → straw garden hat + flower wreath around face\n'
    +'        • Veteran → military beret + flag + service-branch insignia\n'
    +'        • Faith → halo / angel wings + dove + cross icons\n'
    +'        • Pet memorial → angel wings or rainbow bridge + paw silhouettes + flower wreath\n'
    +'      Describe the prop EXPLICITLY: hat color, hat style, position on face, framing (circle / polaroid / silhouette-die-cut).\n'
    +'      Decorative elements AROUND the face cutout (3-5 small illustrations): flames, hearts, sparks, leaves, stars, smoke wisps, paws, etc. — picked from the theme.\n\n'
    +'  ▸ BOTTOM ZONE — NAME PLACEHOLDER\n'
    +'      The personalized name in a CLEAR CONTAINER: dashed box / banner ribbon / chef-tag / luggage-label / certificate badge — pick one that matches the theme.\n'
    +'      Use a REAL plausible placeholder name (e.g. "THOMAS", "JAMES", "MICHAEL", "SARAH", "LUNA"), NOT literal "[NAME]" brackets.\n'
    +'      Typography of the name should echo the headline style.\n\n'
    +'  ▸ OPTIONAL — STAMP / BADGE / ACCENT\n'
    +'      Many POD designs add a small "certified by …" stamp or badge as a humor anchor ("Officially Certified Grill-Crazed Dad — Father\'s Day Approved", "Property of the Cook").\n\n'
    +'═══════════════════════════════════════════════════════════════\n'
    +'STEP 3 — IDEATION SPREAD checklist (force pick DIFFERENT combos):\n'
    +'═══════════════════════════════════════════════════════════════\n'
    +'For each of the '+count+' variants, pick a different combination of:\n'
    +(hasLock
      ?('  • Recipient (vary widely — pick a different recipient per variant when possible, all giftable for "'+occasionLock+'"): dad / stepdad / father-in-law / grandpa / uncle / brother / husband / son / "the man who raised me" — or whatever recipients fit "'+occasionLock+'".\n'
        +'  • OCCASION: 🔒 LOCKED to "'+occasionLock+'" for ALL variants. Do NOT vary.\n')
      :('  • Recipient: dad / mom / grandpa / grandma / husband / wife / son / daughter / best friend / coworker / pet owner / teacher / nurse / soldier / firefighter / trucker.\n'
        +'  • Occasion: birthday / Father\'s Day / Mother\'s Day / Christmas / anniversary / retirement / graduation / new baby / housewarming / pet memorial / wedding / Veteran\'s Day / "just because".\n'))
    +'  • Hobby/identity hook: fishing / golf / coffee / gardening / cars / motorcycle / cooking / BBQ / music / books / dogs / cats / faith / hunting / camping / running / gym / nursing / teaching.\n'
    +'  • Emotional angle: humor ("World\'s Okayest Dad") / sentimental ("Forever in our hearts") / pride ("Proud Mom of a Marine") / inside-joke ("Dad jokes since 1985") / legacy ("Grandpa\'s fishing crew est. 1985") / playful ("Kiss the Cook").\n'
    +'  • Headline-typography style: classic serif distressed, chunky display sans, handlettered script, vintage western, gothic, modern condensed, varsity, country, blackletter.\n'
    +(hasLock
      ?'AVOID clustering on the same RECIPIENT + HOBBY combo. Every variant must feel like a distinct SKU within the "'+occasionLock+'" niche.\n\n'
      :'AVOID clustering — every variant should feel like it belongs to a DIFFERENT Amazon listing in a different micro-niche.\n\n')
    +lockBlock
    +hintBlock
    +contextBlock
    +'═══════════════════════════════════════════════════════════════\n'
    +'OUTPUT FORMAT — STRICT (the consumer pipeline parses on these headers):\n'
    +'═══════════════════════════════════════════════════════════════\n'
    +'For EACH variant output ONE paragraph (110-180 words) that is a Flow-ready image prompt. The paragraph MUST follow this structure:\n\n'
    +'  (a) OPENING — exact phrase: "Same product as the reference image — preserve the exact product category, structure, shape, silhouette, dimensions, base color, base material, finish, and print-area location pixel-faithful to the reference. ONLY the printed design composition inside the print area changes for this variant. "\n'
    +'  (b) THEME LINE: "Design theme: [recipient] + '+(hasLock?'"'+occasionLock+'"':'[occasion]')+' + [hobby/identity hook] — [emotional angle]."'+(hasLock?' (occasion is LOCKED to "'+occasionLock+'" — every variant must use exactly this phrase as the occasion slot)':'')+'\n'
    +'  (c) TOP ZONE description: state the headline TEXT (in quotes), the sub-line TEXT (in quotes), and the typography style.\n'
    +'  (d) MIDDLE ZONE description: state the FACE-CUTOUT integration — what thematic prop sits on/around the face (hat type, color, position), how the face is framed (circle / polaroid / die-cut), and 3-5 named decorative elements around it (specific named icons, NOT vague "decorations").\n'
    +'  (e) BOTTOM ZONE description: state the personalization name placeholder TEXT (in quotes, use a real plausible name like THOMAS / JAMES / SARAH), the container style (dashed-box / ribbon / chef-tag / luggage-label / certificate), and the typography.\n'
    +'  (f) OPTIONAL stamp/badge: if it fits the theme, add a small certifying stamp with its text in quotes.\n'
    +'  (g) COLOR PALETTE: name 3-4 specific colors used in the printed design (e.g. "distressed gold, off-white, charcoal, ember red"). Base product color stays unchanged.\n'
    +'  (h) PHOTOGRAPHY: "Studio product photo on pure white background, the [product] flat-laid / hanging with adjustable strap, fills ~75% of frame, sharp focus on the printed design, soft natural overhead light, subtle drop shadow below."\n'
    +'  (i) CLOSING — exact phrase: "Photoreal print-on-product mockup quality, the printed design appears flat and integrated on the fabric/surface (not floating, not 3D-bevelled), no extra text or watermarks outside the print area. If a face reference image is attached, use THAT EXACT face inside the prop hat/frame (cut out cleanly, keep the same identity, age, ethnicity, expression); if no face is attached, render a generic friendly adult face that matches the theme demographic."\n\n'
    +'Output ONLY the variants in this exact format, no preamble, no markdown, no commentary:\n';
}

// IDEATION variant — NO-FACE mode for decor / wreath / sign / ornament products.
// Same blank product, fresh themed COMPOSITION, but composition centers on
// thematic ICONOGRAPHY (eagle, wreath, flag, bell, star, floral) — NOT a face
// cutout. No B2 face attached, no "prop hat on face", no generic-face fallback.
function _wfBuildIdeationVariantPromptNoFace(count,userHint,productCtx,productSize,audience,mainScript,occasionLock){
  var hasLock=!!(occasionLock&&occasionLock.trim());
  var hintBlock=userHint
    ?'USER HINT — steer ideas toward this direction:\n'+userHint+'\n\n'
    :(hasLock
      ?'(No user hint — explore '+count+' DIFFERENT thematic angles / iconography sets / color stories ALL within the locked occasion above.)\n\n'
      :'(No user hint — explore '+count+' DIFFERENT micro-niches / occasions / decor styles. Maximise spread; do not cluster around one theme.)\n\n');

  var lockBlock='';
  if(hasLock){
    lockBlock=''
      +'═══════════════════════════════════════════════════════════════\n'
      +'🔒 OCCASION LOCK — HARD CONSTRAINT (overrides any conflict below):\n'
      +'═══════════════════════════════════════════════════════════════\n'
      +'EVERY single variant MUST target this exact occasion: "'+occasionLock+'".\n'
      +'• Do NOT generate variants for other occasions.\n'
      +'• All headlines, taglines, iconography, color cues, ribbon copy must read coherently as a "'+occasionLock+'" product.\n'
      +'• Spread VARIANTS along these axes ONLY: iconography set + headline-style + color palette + decorative motif. NOT occasion.\n\n';
  }

  var contextBlock='';
  if(productCtx)contextBlock+='### B3 PRODUCT DESCRIPTION\n'+productCtx+'\n\n';
  if(productSize)contextBlock+='### REAL-WORLD SIZE\n'+productSize+'\n\n';
  if(audience)contextBlock+='### CURRENT AUDIENCE (B1) — use as a HINT only; ideas may target ADJACENT audiences'+(hasLock?' (but stay within the locked occasion)':'')+'\n'+audience+'\n\n';
  if(mainScript)contextBlock+='### CURRENT MAIN SCRIPT (B1) — the EXISTING idea. Generate DIFFERENT ideas, do not duplicate.\n'+mainScript+'\n\n';

  return ''
    +'You are a DECOR / SIGN / WREATH / ORNAMENT design composer. The user has a non-face customizable product (reference image attached) — examples: door wreath, hanging sign, ornament, plaque, wall decor, bell sign, banner. Brainstorm '+count+' completely different DESIGN LAYOUTS that all sit on the same physical product, each as a different SKU.\n\n'
    +'CRITICAL: this product does NOT have a face-cutout zone. DO NOT include a face photo, do NOT describe "prop hat on face", do NOT describe a "buyer\'s photo dropped in". The hero of every variant is THEMATIC ICONOGRAPHY (symbolic art) — not a human portrait.\n\n'
    +'═══════════════════════════════════════════════════════════════\n'
    +'STEP 1 — KEEP (from reference image, STRICT pixel-faithful):\n'
    +'═══════════════════════════════════════════════════════════════\n'
    +'• Product CATEGORY and physical STRUCTURE: e.g. round door wreath / hanging bell sign / bow + plaque / circular ornament / wood plank sign.\n'
    +'• SHAPE / SILHOUETTE / DIMENSIONS / parts: pixel-faithful to reference (same hanging mechanism, same bow, same rope, same frame).\n'
    +'• BASE COLOR + material/finish: e.g. if reference is a navy metal bell with gold filigree, every variant stays a navy metal bell with gold filigree — never swap base color or material.\n'
    +'• Print/engrave-area LOCATION + boundary: the printable / engraved zone exists in the same place; only the CONTENT inside it changes.\n'
    +'• Photography quality: clean lifestyle / installed-on-door shot, product fills ~60-80% of frame, sharp focus, soft natural light.\n\n'
    +'═══════════════════════════════════════════════════════════════\n'
    +'STEP 2 — REPLACE (the whole point — each variant a fresh idea):\n'
    +'═══════════════════════════════════════════════════════════════\n'
    +'Each variant must compose a COMPLETE design with these zones:\n\n'
    +'  ▸ TOP / HEADLINE ZONE\n'
    +'      Big display typography (1-6 words) — vintage serif, distressed display, bold sans, handlettered script — pick what matches the theme.\n'
    +'      Optional sub-line (3-8 words) — date range, motto, family name banner, etc.\n\n'
    +'  ▸ CENTER ZONE — THEMATIC ICONOGRAPHY (NO FACES)\n'
    +'      The signature design move: symbolic art that screams the theme — NOT a human portrait. Examples by theme:\n'
    +'        • Patriotic / 250th anniversary → bald eagle crest, shield, crossed flags, liberty bell, stars, laurel branches.\n'
    +'        • Christmas → pine wreath, holly + berries, snowflakes, cardinals, deer silhouette, ornaments, stars.\n'
    +'        • Fall / Thanksgiving → maple leaves, pumpkin cluster, wheat sheaves, sunflowers, gourds, plaid ribbon.\n'
    +'        • Spring / Easter → tulips, eggs, bunny silhouette, daisies, butterflies, pastel ribbon.\n'
    +'        • Floral memorial → poppies, daisies, eucalyptus, roses, ribbons, dove silhouette.\n'
    +'        • Nautical → anchor, rope, ship wheel, compass rose, lighthouse.\n'
    +'        • Farmhouse → cotton stems, sunflower, vintage truck, plaid bow, wood grain.\n'
    +'      Describe the iconography EXPLICITLY: which symbols, their layout (radial / wreath / crest / banner), their style (3D embroidered / engraved metal / painted wood / paper-craft layered), and 3-5 named accent elements.\n\n'
    +'  ▸ BOTTOM / RIBBON / BANNER ZONE\n'
    +'      A ribbon banner, plaque strip, or scroll carrying a short text: occasion name + date / family name / motto. Use a REAL plausible placeholder text (e.g. "THE SMITH FAMILY", "1776 – 2026", "BLESSED & GRATEFUL", "HOME SWEET HOME"), NOT literal "[NAME]" brackets.\n'
    +'      State the container style (ribbon / plaque / scroll / banner) and the typography.\n\n'
    +'  ▸ OPTIONAL — BORDER / FRAME / WREATH RING\n'
    +'      Decorative perimeter that ties the composition: laurel ring, rope frame, filigree border, star arc, floral ring.\n\n'
    +'═══════════════════════════════════════════════════════════════\n'
    +'STEP 3 — IDEATION SPREAD checklist (force pick DIFFERENT combos):\n'
    +'═══════════════════════════════════════════════════════════════\n'
    +'For each of the '+count+' variants, pick a different combination of:\n'
    +(hasLock
      ?('  • OCCASION: 🔒 LOCKED to "'+occasionLock+'" for ALL variants. Do NOT vary.\n'
        +'  • Iconography set (vary widely): pick a different symbolic centerpiece per variant within the locked occasion.\n')
      :('  • Occasion: 4th of July / Christmas / Thanksgiving / Easter / Fall / Spring / Memorial / Anniversary / "everyday home".\n'
        +'  • Iconography set: pick a different symbolic centerpiece per variant.\n'))
    +'  • Visual style: 3D embroidered / engraved metal / painted wood / paper-craft layered / vintage litho / watercolor / line-art folk-art.\n'
    +'  • Color palette: pick 3-4 specific named colors per variant (e.g. "navy + cream + ember red + antique gold").\n'
    +'  • Headline-typography style: classic serif distressed, chunky display sans, handlettered script, vintage western, varsity, country, blackletter.\n'
    +'  • Emotional tone: patriotic-proud / cozy-festive / solemn-memorial / playful-folk / elegant-formal.\n'
    +(hasLock
      ?'AVOID clustering on the same iconography set. Every variant must feel like a distinct SKU within the "'+occasionLock+'" niche.\n\n'
      :'AVOID clustering — every variant should feel like it belongs to a DIFFERENT Amazon listing in a different micro-niche.\n\n')
    +lockBlock
    +hintBlock
    +contextBlock
    +'═══════════════════════════════════════════════════════════════\n'
    +'OUTPUT FORMAT — STRICT (the consumer pipeline parses on these headers):\n'
    +'═══════════════════════════════════════════════════════════════\n'
    +'For EACH variant output ONE paragraph (110-180 words) that is a Flow-ready image prompt. The paragraph MUST follow this structure:\n\n'
    +'  (a) OPENING — exact phrase: "Same product as the reference image — preserve the exact product category, structure, shape, silhouette, dimensions, base color, base material, finish, and design-area location pixel-faithful to the reference. ONLY the design composition inside the design area changes for this variant. "\n'
    +'  (b) THEME LINE: "Design theme: '+(hasLock?'"'+occasionLock+'"':'[occasion]')+' + [iconography centerpiece] — [emotional tone]."\n'
    +'  (c) HEADLINE ZONE description: state the headline TEXT (in quotes), optional sub-line TEXT (in quotes), and typography style.\n'
    +'  (d) CENTER ICONOGRAPHY description: name the symbolic centerpiece EXPLICITLY (eagle crest / pine wreath / cotton sheaf / etc.), its layout (radial / crest / banner / wreath-ring), its visual style (3D embroidered / engraved metal / painted wood / paper-craft layered), and 3-5 named accent elements. ABSOLUTELY NO human face, NO portrait, NO photo-cutout.\n'
    +'  (e) BOTTOM / RIBBON / BANNER ZONE: state the banner text in quotes (use a real plausible placeholder like "THE SMITH FAMILY" / "1776 – 2026" / "HOME SWEET HOME"), container style (ribbon / plaque / scroll), and typography.\n'
    +'  (f) OPTIONAL border/frame: if it fits the theme, describe a laurel/rope/filigree/floral perimeter.\n'
    +'  (g) COLOR PALETTE: name 3-4 specific colors used in the design composition (e.g. "navy, cream, ember red, antique gold"). Base product color stays unchanged.\n'
    +'  (h) PHOTOGRAPHY: "Clean product / lifestyle photo, the [product] hanging on a [door / wall / window], fills ~70% of frame, sharp focus on the design composition, soft natural daylight, gentle shadow."\n'
    +'  (i) CLOSING — exact phrase: "Photoreal mockup quality, the design appears flat / engraved / embroidered on the product surface as appropriate to material (not floating, not 3D-bevelled where inappropriate), no extra text or watermarks outside the design area. NO human faces, NO portraits in this design — iconography only."\n\n'
    +'Output ONLY the variants in this exact format, no preamble, no markdown, no commentary:\n';
}

// Helper: append "VARIANT N: <description>" output template to ideation prompt
function _wfAppendVariantHeaders(prompt,count){
  for(var i=1;i<=count;i++){
    prompt+='VARIANT '+i+': <one paragraph following all 6 rules above — fresh idea, completely different from the others>\n';
  }
  return prompt+'\nNo preamble, no markdown, no commentary. Just the VARIANT N: blocks.\n';
}

function _wfParseVariantPrompts(text,count){
  var out=[];
  for(var i=1;i<=count;i++){
    // Match "VARIANT N:" through to either next "VARIANT M:" or end
    var rx=new RegExp('VARIANT\\s+'+i+'\\s*[:\\.]\\s*([\\s\\S]*?)(?=VARIANT\\s+\\d+\\s*[:\\.]|$)','i');
    var m=text.match(rx);
    if(m&&m[1])out.push(m[1].trim().replace(/^[-*•]\s*/,''));
  }
  return out;
}

function _wfRenderVariantPrompts(prompts,count){
  var grid=document.getElementById('wfVariantPromptsGrid');
  if(!grid)return;
  var html='';
  for(var i=0;i<count;i++){
    var v=prompts[i]||'';
    html+='<div style="background:#0f172a;border:1px solid #334155;border-radius:6px;padding:8px">'
      +'<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:4px">'
      +'<span style="font-size:9px;font-weight:800;color:#fbbf24;text-transform:uppercase">Variant '+(i+1)+'</span>'
      +'<span style="font-size:8px;color:#64748b">editable</span>'
      +'</div>'
      +'<textarea id="wfVariantPrompt_'+(i+1)+'" rows="5" style="width:100%;background:#020617;border:1px solid #475569;color:#fde68a;padding:6px 8px;border-radius:4px;font-size:10px;resize:vertical;font-family:inherit;line-height:1.4" placeholder="Variant '+(i+1)+' prompt...">'+_wfEscHtml(v)+'</textarea>'
      +'</div>';
  }
  grid.innerHTML=html;
}

function _wfEscHtml(s){
  return String(s||'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
}

function wfSendVariantsToFlow(){
  var st=document.getElementById('wfVariantStatus');
  function setStatus(html){if(st)st.innerHTML=html}

  if(!_wfProductDataUrl){
    alert('B3: chưa có product image. Upload hoặc generate ở B3 trước.');
    return;
  }
  var count=parseInt(document.getElementById('wfVariantCount').value,10)||4;
  var prompts=[];
  var missing=[];
  for(var i=1;i<=count;i++){
    var el=document.getElementById('wfVariantPrompt_'+i);
    var t=el?(el.value||'').trim():'';
    if(!t){missing.push(i);continue}
    prompts.push(t);
  }
  if(!prompts.length){
    alert('Chưa có variant prompt. Click "1. Generate Prompts" trước.');
    return;
  }
  if(missing.length){
    if(!confirm('Variant '+missing.join(', ')+' trống — gửi '+prompts.length+'/'+count+' variant. Tiếp tục?'))return;
  }

  // Auto-attach B2 person A as the FACE source for the mockup's face cutout.
  // This keeps the same demographic across all variants (brand consistency).
  // If user doesn't have B2 person, Flow generates a generic face.
  // EXCEPTION: no-face mode (decor / wreath / sign) — never attach a face.
  var noFaceElSend=document.getElementById('wfVariantNoFace');
  var noFaceModeSend=!!(noFaceElSend&&noFaceElSend.checked);
  var inputImages=[{name:'product.png',url:_wfProductDataUrl}];
  var faceSummary=[];
  if(noFaceModeSend){
    faceSummary.push('no-face design — face skipped');
  }else if(_wfPersonADataUrl){
    inputImages.push({name:'face_person.png',url:_wfPersonADataUrl});
    faceSummary.push('B2 face attached');
  }else{
    faceSummary.push('generic face (no B2)');
  }

  var payload={
    __zps:true,
    type:'PUSH_PROMPTS',
    refPrompts:[],
    prompts:prompts,
    inputImages:inputImages,
  };

  var ackTimer=setTimeout(function(){
    setStatus('<span style="color:#fbbf24">⏳ Đã post — chưa có ack. Cài Zecom Product Swap extension chưa? (bridge ready='+_wfFlowExtReady+')</span>');
  },2000);

  function onAck(e){
    if(e.source!==window||!e.data||!e.data.__zps_ack)return;
    if(e.data.type!=='PUSH_PROMPTS')return;
    clearTimeout(ackTimer);
    window.removeEventListener('message',onAck);
    if(e.data.ok){
      var r=(e.data.response)||{};
      setStatus('<span style="color:#6ee7b7">✓ Đã đẩy '+prompts.length+' variants ('+faceSummary.join(', ')+') sang Flow — session '+(r.sessionId||'?')+'. Output → <code>zecom-swap/</code></span>');
    }else{
      setStatus('<span style="color:#fca5a5">✗ Extension báo lỗi: '+(e.data.error||'unknown')+'</span>');
    }
  }
  window.addEventListener('message',onAck);

  setStatus('<span style="color:#fbbf24">Đang gửi '+prompts.length+' variants ('+faceSummary.join(', ')+')...</span>');
  window.postMessage(payload,'*');
}

var WF_IMG_KEYS=['usp','ba','comp','feat','detail','guide'];
var _wfGeneratedImages={};

// ALL image types need a person WEARING/USING the product
var WF_PERSON_TYPES={'usp':1,'ba':1,'comp':1,'feat':1,'detail':1,'guide':1};
var WF_NO_PERSON_TYPES={};

// Compact RefPrefix dành riêng cho Flow path — bỏ giải thích dài, giữ rule cốt lõi.
// Mục tiêu: ~600-900 chars thay vì ~2-3K của _wfRefPrefix.
function _wfRefPrefixFlow(imageType){
  var parts=[];
  var hasA=!!_wfPersonADataUrl,hasB=!!_wfPersonBDataUrl,hasPr=!!_wfProductDataUrl;
  var isFBA=_wfProductType==='fba';
  var roleA=isFBA?'MAIN USER / INSTALLER':'GIFT RECEIVER';
  var roleB=isFBA?'BENEFICIARY / BYSTANDER':'GIFT GIVER';
  var sizeHint='';
  try{var sizeEl=document.getElementById('wfProductSize');if(sizeEl)sizeHint=(sizeEl.value||'').trim();}catch(e){}
  if(hasPr){
    parts.push('🔒 PRODUCT REF = GROUND TRUTH. Match category, shape, proportions, parts, material, colors, branding EXACTLY from the attached product image. Image wins over any conflicting text. Do NOT morph into a different product.');
    if(sizeHint)parts.push('Product real-world size: "'+sizeHint+'". Keep this scale consistent across all images in the set.');
  }
  if(hasA&&hasB){
    parts.push('TWO face refs: A = '+roleA+', B = '+roleB+'. Each person keeps their own face — never swap or blend. Copy faces pixel-faithful from refs (same skin, pores, hair, age). Do NOT smooth / brighten / slim / beautify.');
  }else if(hasA){
    parts.push('Face ref A = '+roleA+'. Copy face pixel-faithful (skin, pores, hair, age). Do NOT beautify. Secondary role if any = different generated face.');
  }else if(hasB){
    parts.push('Face ref B = '+roleB+'. Primary role = fresh different face. Copy B face pixel-faithful, no beautification.');
  }
  if(hasA||hasB){
    parts.push('GAZE: main person looks STRAIGHT AT CAMERA, confident expression. Never blank stare or eyes off-frame.');
    parts.push('CHARACTER CONSISTENCY: same identity (face, skin tone, hair, age, body) across every image in the set. Vary pose + expression, never identity.');
    parts.push(isFBA?'FBA roles: MAIN USER uses/holds product, BENEFICIARY watches passively (no touching).':'POD roles: RECEIVER wears/holds the customized product. GIVER presents it or smiles beside, never wears it.');
  }
  // Per-image role assignment (giữ vì rất quan trọng cho từng key)
  if(imageType&&(hasA||hasB)){
    var perImage=_wfImageRoleAssignment(imageType,isFBA,hasA,hasB);
    if(perImage)parts.push('FOR THIS IMAGE ('+imageType.toUpperCase()+'):\n'+perImage);
  }
  return parts.length?parts.join('\n\n')+'\n\n':'';
}

function _wfRefPrefix(imageType,opts){
  var parts=[];
  var hasA=!!_wfPersonADataUrl,hasB=!!_wfPersonBDataUrl,hasPr=!!_wfProductDataUrl;
  var isFBA=_wfProductType==='fba';
  var roleA=isFBA?'MAIN USER / INSTALLER':'GIFT RECEIVER';
  var roleB=isFBA?'BENEFICIARY / BYSTANDER':'GIFT GIVER';
  var skipNoRefWarning=!!(opts&&opts.skipNoRefWarning);

  // User-supplied physical size hint — inject into product lock so AI gets a scale anchor
  var sizeHint='';
  try{
    var sizeEl=document.getElementById('wfProductSize');
    if(sizeEl)sizeHint=(sizeEl.value||'').trim();
  }catch(e){}

  // PRIORITY NOTICE — must come FIRST, before any other rules
  if(hasPr){
    parts.push('🔒 PRIORITY NOTICE — REFERENCE IMAGE IS GROUND TRUTH 🔒\n'
      +'A product reference image is attached. BEFORE you read anything else in this prompt, INSPECT THAT IMAGE and identify what physical product it shows (the category — pillow / mug / standee / keychain / cake topper / money holder / etc.).\n'
      +'• The product category in your generated image MUST MATCH the reference image — NOT the text below.\n'
      +'• If any text in the prompt below describes the product differently from what the reference shows (e.g. text says "cake topper" but reference shows a money holder card), the IMAGE WINS. Generate what the reference shows, not what the text says.\n'
      +'• Do NOT swap the product for another product type even if the text seems to suggest it.\n'
      +'This notice overrides any conflicting description that follows.\n');
  }else if(!skipNoRefWarning){
    parts.push('⚠️ NO PRODUCT REFERENCE IMAGE PROVIDED ⚠️\n'
      +'The user has not attached a reference photo of the actual product. To avoid hallucinating the wrong product type:\n'
      +'• Read the prompt below CAREFULLY and only render the SPECIFIC product mentioned (e.g. "money holder card" = a paper/cardstock holder for cash, NOT a cake topper).\n'
      +'• If the prompt is ambiguous about product category, choose the most LITERAL interpretation of the product name.\n'
      +'• Do NOT default to a generic "cake topper" or "frame" or "card" if the prompt mentions a different product.\n');
  }

  if(hasPr){
    if(isFBA){
      parts.push('PRODUCT REFERENCE IMAGE ATTACHED — FBA STRICT PRODUCT LOCK.\n'
        +'This reference is the EXACT real product the customer will receive. Reproduce it with PHOTOGRAPHIC FIDELITY in every generated image:\n'
        +'• SHAPE / SILHOUETTE: preserve the outline, curves, edges, and all structural elements exactly as in the reference. NO rounding of corners that are sharp, NO sharpening of corners that are rounded, NO simplification.\n'
        +'• PROPORTIONS: preserve the width-to-height-to-depth ratio EXACTLY. Do NOT stretch, squash, scale non-uniformly, or redesign the product.\n'
        +'• DIMENSIONS: the product must look the same physical size and volume as the reference (no shrinking into a toy, no blowing up).\n'
        +'• PARTS: every part visible in the reference (handles, legs, lid, straps, seams, buttons, ports, joints, feet, hinges, zippers, stitching, labels, logos) must appear in the generated image in the same position, size, and count. Do NOT invent parts that are not in the reference. Do NOT remove parts that are in the reference.\n'
        +'• MATERIAL / FINISH: match the material texture (matte, glossy, fabric weave, metal brushing, wood grain, plastic sheen). Preserve transparency/opacity properties.\n'
        +'• COLORS: match the exact hue, saturation, and pattern. Preserve print/pattern alignment.\n'
        +'• BRANDING: keep any logo, text, or label exactly as it appears — same font, same placement, same size, same color.\n'
        +'If the scene angle differs (e.g. product held in hand vs. flat-lay reference), ROTATE the product in 3D to that angle but KEEP the shape/proportions/parts/finish identical. Do NOT morph the product into a similar-but-different object.');
    }else{
      parts.push('PRODUCT REFERENCE IMAGE ATTACHED — POD STRICT PRODUCT LOCK.\n'
        +'This reference is the EXACT customizable product. Reproduce its BASE STRUCTURE with PHOTOGRAPHIC FIDELITY. The product has TWO zones:\n'
        +'  (a) BASE STRUCTURE — fixed, never changes (e.g. the acrylic standee shape + metal spring base, the pillow form/seams/edges, the mug body/handle, the keychain ring/charm body, the t-shirt cut, etc.)\n'
        +'  (b) PERSONALIZATION AREA — the small zone where the customer\'s photo/text gets placed (e.g. the printed face on a standee, the printed photo on a pillow front, the engraved text on a charm). ONLY this zone reflects the buyer\'s upload.\n'
        +'STRICT RULES — apply ALL:\n'
        +'• PRODUCT CATEGORY: keep it the EXACT same product category as the reference. If the ref is a Spring Acrylic Standee, generate an acrylic standee on a spring — NOT a toy car, NOT a figurine, NOT a snow globe. If the ref is a custom pillow, do NOT turn it into a frame/poster/canvas. If the ref is a keychain, do NOT turn it into a charm bracelet.\n'
        +'• SHAPE / SILHOUETTE of the BASE: preserve outline, curves, edges, structural elements exactly. Acrylic standee = flat printed shape on a base. Spring base = metal coiled spring. Pillow = soft fabric form with stitched seams. Keep these identical.\n'
        +'• PROPORTIONS: width-to-height-to-depth ratio EXACT. No stretching/squashing/redesigning.\n'
        +'• PHYSICAL SIZE: same real-world size relative to person/hand/environment (a small standee stays palm-sized, not desk-sized; a pillow stays pillow-sized, not bed-sized).\n'
        +'• PARTS: every visible part in the reference (spring coils, base plate, printed area, seams, straps, hinges, holes, edges) appears in the same position/size/count. Do NOT invent parts. Do NOT remove parts.\n'
        +'• MATERIAL / FINISH: match texture (acrylic glossy, fabric weave, metal, ceramic, wood). Preserve transparency/opacity (acrylic = clear; fabric = opaque).\n'
        +'• COLORS of the BASE: match exactly (e.g. transparent acrylic stays clear, silver spring stays silver, white pillow stays white).\n'
        +'• PERSONALIZATION ZONE: ONLY this zone may differ from reference (it shows the new face/photo/text). Position, size, and shape of this zone must stay the same — do NOT enlarge it, do NOT relocate it, do NOT change its outline.\n'
        +'• If the scene angle differs from the reference, ROTATE the product in 3D to that angle but KEEP base shape/proportions/parts/finish identical. Do NOT morph the product into a similar-but-different object.\n'
        +'IF UNSURE WHAT THE PRODUCT IS — look at the reference image, NOT the text description. The image is ground truth.');
    }
    if(sizeHint){
      parts.push('PRODUCT REAL-WORLD SIZE (user-specified): "'+sizeHint+'". Use this as the SCALE ANCHOR. The product in this image MUST appear at this physical size relative to the person, hand, table, environment. Do NOT enlarge it to fill the frame, do NOT shrink it to look distant. If the scene needs more visual impact, use camera zoom/crop, NOT product upscaling. This same physical size MUST be consistent ACROSS EVERY image in this listing set — no image should show the product noticeably bigger or smaller than the others.');
    }
  }
  if(hasA||hasB){
    // Strong anti-plastic rule for the referenced face — the model often "improves"/smooths the ref face which makes it plastic
    var antiPlasticRefRule='\n\n🔒 PRESERVE REFERENCE FACE EXACTLY (CRITICAL — overrides any beautification instinct):\n'
      +'- TREAT THE REFERENCE FACE PHOTO AS A LOCKED CASTING: copy the face features pixel-for-pixel from the reference. DO NOT smooth the skin. DO NOT remove pores. DO NOT brighten or whiten. DO NOT slim the face. DO NOT enlarge eyes or sharpen the jawline. DO NOT remove natural expression lines. DO NOT change skin tone, hair color, or eye color.\n'
      +'- The reference photo is already a real DSLR photograph of a real person — the generated image MUST keep that real-photo quality (visible pores, real hair strands, natural lighting, soft DSLR bokeh). Match the realism level of the reference exactly.\n'
      +'- The skin on the generated face must look INDISTINGUISHABLE from the reference: same pore detail, same micro-texture, same color variation, same imperfections. NOT smoother, NOT cleaner, NOT shinier than the reference.\n'
      +'- ABSOLUTELY AVOID on the referenced person: smooth waxy plastic skin, glowing poreless skin, doll-like 3D-rendered face, CGI / Pixar / Disney look, magazine-cover retouch, Instagram filter, ring-light glow, mathematically symmetric features, "AI beauty enhancement". If the generated face looks more polished than the reference, REGENERATE.';
    var roleMap='';
    if(hasA&&hasB){
      roleMap='TWO PERSON FACE REFERENCES ATTACHED (in this order):\n'
        +'- PERSON A = '+roleA+': use this face for the primary role.\n'
        +'- PERSON B = '+roleB+': use this face for the secondary role.\n'
        +'Both faces MUST look like REAL DSLR photos. When both roles appear in a scene, each person keeps their own face — DO NOT swap or blend faces.'+antiPlasticRefRule;
    }else if(hasA){
      roleMap='PERSON A FACE REFERENCE ATTACHED = '+roleA+': use this face for the primary role.'
        +(isFBA?' For scenes requiring a BENEFICIARY/BYSTANDER as well, generate a DIFFERENT face (different age/gender/ethnicity) — not from any reference photo. The generated different face also follows the same DSLR-photoreal rules below.':' For scenes with the GIVER too, generate a DIFFERENT face for the giver — also DSLR-photoreal per rules below.')+antiPlasticRefRule;
    }else if(hasB){
      roleMap='PERSON B FACE REFERENCE ATTACHED = '+roleB+': use this face for the secondary role. The primary role ('+roleA+') is generated fresh with a DIFFERENT face (described in the script).'+antiPlasticRefRule;
    }
    parts.push(roleMap);
    parts.push(isFBA
      ?'FBA ROLE NOTES: MAIN USER/INSTALLER handles the product (demoing, using, installing). BENEFICIARY/BYSTANDER does NOT touch the product — they enjoy the result passively (family watching, customer seeing, colleague benefiting). When only one role fits the scene, use that role\'s face.'
      :'POD ROLE NOTES: GIFT RECEIVER wears/keeps/uses the customized product. GIFT GIVER presents/hands over the gift or smiles beside the receiver — giver does NOT wear the product. When only one role fits the scene, use the receiver face by default.');
    // Per-image role assignment
    if(imageType){
      var perImage=_wfImageRoleAssignment(imageType,isFBA,hasA,hasB);
      if(perImage)parts.push('IMAGE-SPECIFIC ROLE ASSIGNMENT for this particular image ('+imageType.toUpperCase()+'):\n'+perImage);
    }
  }
  // Gaze direction — locked to AT CAMERA (also enforced in B2 person photo). No B3 dropdown.
  var gazeRuleFBA='GAZE DIRECTION (CRITICAL — mode: AT CAMERA): The main user MUST look STRAIGHT AT THE CAMERA — direct eye contact with the viewer, confident expression, hero/portrait composition (the person presents themselves face-on while still clearly holding/using the product). The product remains the visual anchor of the composition (well-lit, in focus). NEVER allow: blank stare into space, eyes drifting off-frame, looking at the floor, eyes closed, dazed/absent expression. Beneficiaries/bystanders if present can gaze at the main user OR also at the camera with friendly expression.';
  var gazeRulePOD='GAZE DIRECTION (CRITICAL — mode: AT CAMERA): The receiver MUST look STRAIGHT AT THE CAMERA — direct eye contact with the viewer, warm confident expression, hero/portrait composition while still clearly wearing/holding the customized product. The product remains the visual anchor. If a GIFT GIVER is in the scene, they may also look at the camera (smiling alongside) OR at the receiver. NEVER allow: blank stare into space, eyes drifting away, looking at the floor, eyes closed, dazed/absent expression.';
  // Pose & expression diversity — keep B5 set from feeling like the same posed studio shot 6 times
  var diversityRule='POSE & EXPRESSION DIVERSITY (across this listing set, not per-image): vary the person\'s pose, body language, and micro-expression so each image feels like a DIFFERENT MOMENT — not the same posed studio shot repeated. Acceptable variations: 3/4-turn body angle, side angle, hero front, candid mid-action, slight tilt of head, leaning posture; expressions can range from warm closed-mouth smile, soft thoughtful look, genuine laugh, focused attention, calm contentment, surprised delight; gestures can include holding the product up to admire, gently touching the printed design, hugging it close, presenting it forward, mid-action of using/wearing it. Faces and bodies must look RELAXED and AUTHENTIC — natural shoulders (not stiff), natural hands (not stock-photo claw), natural smile lines. AVOID: identical pose across images, frozen forced grin, stiff catalog stance, hands-on-hip cliche, model-pointing-at-product cliche.';
  // Character consistency — same face/body/identity from B2 reference across the entire listing set
  var consistencyRule='CHARACTER CONSISTENCY (CRITICAL — same identity across every image in this set): the protagonist (Person A reference) keeps EXACTLY the same face — same facial features, same skin tone, same eye color, same hairstyle and hair color, same age, same body type, same general clothing palette/style — across ALL 6 listing images and across all A+ images. Treat the reference photo as the "casting choice"; the same actor plays the role in every shot. Pose and expression vary (per the diversity rule), but the IDENTITY does NOT change. If Person B is also referenced, B keeps a consistent identity too — and A vs B always have CLEARLY DIFFERENT faces (different bone structure, hair, age range). Skin stays clear and healthy in every image — same realism level the reference photo set, NEVER suddenly add acne / red blotches / heavy under-eyes in any single image. The viewer should instantly recognise A as the same person scene-to-scene.';
  if((hasA||hasB)&&hasPr){
    if(isFBA){
      parts.push('CRITICAL PRODUCT: Show the product being used/held by the designated role naturally. Do NOT add a separate standalone product image floating alongside. ONE product instance only. '
        +'Scale the product relative to the person realistically — a hand-held item stays hand-held size, a furniture piece stays furniture size. Do NOT distort proportions to fit the composition; instead crop/reframe the scene. The product silhouette + parts + finish from the reference must remain intact.');
      parts.push(gazeRuleFBA);
      parts.push(diversityRule);
      parts.push(consistencyRule);
    }else{
      // POD: person wears/uses the customized product — no separate product showcase
      var podProdRule=[];
      podProdRule.push('CRITICAL POD PRODUCT RULE: The product appears ONLY as what the person is wearing / holding / using. ZOOM/FRAME so the worn/held product is clearly visible, sharp, and the visual focal point of the composition.');
      podProdRule.push('DO NOT add: a separate product shot, product inset, secondary product instance, product callout card, product showcase panel, floating product render, or any standalone product image anywhere in the frame.');
      podProdRule.push('DO NOT place a duplicate of the product next to the person — one product instance total, attached to the person.');
      podProdRule.push('SIZE FIDELITY: the product must appear at its REAL physical size relative to the person — a pillow stays pillow-sized (not bed-sized), a mug stays mug-sized (not jug-sized), a keychain stays keychain-sized (not plate-sized), a t-shirt fits the torso (not oversized billboard). Do NOT oversize the product to fill the frame — use camera zoom/crop instead.');
      podProdRule.push(gazeRulePOD);
      podProdRule.push(diversityRule);
      podProdRule.push(consistencyRule);
      if(imageType==='detail'){podProdRule.push('For DETAIL shot: close-up on the product being held — you may crop the person to focus tightly on the worn/held product.');}
      if(imageType==='feat'){podProdRule.push('For FEATURES: feature callouts point DIRECTLY to parts of the worn/held product on the person, not to a separate product render.');}
      parts.push(podProdRule.join(' '));
    }
  }
  return parts.length?parts.join('\n')+'\n\n':'';
}

// Per-image role assignment based on product type + image type
function _wfImageRoleAssignment(imageType,isFBA,hasA,hasB){
  if(isFBA){
    switch(imageType){
      case 'usp': return '- USP = HERO LIFESTYLE + INFOGRAPHIC CALLOUTS combined. Show PERSON A (MAIN USER) actively using/demonstrating the product as the central hero (50-60% of frame). 3-4 USP callouts (FLAT 2D modern UI icon + 2-3 word label each, optionally inside a clean rounded pill) arranged AROUND the hero in negative space (not overlapping). ONE headline at top (≤7 words), FLAT 2D bold solid-color typography (NO 3D bevel, NO emboss, NO chrome). Only 1 person.';
      case 'ba':  return '🔒 SIZE OVERRIDE — READ FIRST 🔒\n- HARD RULE: BEFORE panel MUST be visibly SMALLER than AFTER. Width ratio ≈ 30-40% (BEFORE) : 60-70% (AFTER). NEVER 50/50, NEVER BEFORE bigger than AFTER. AFTER is always the dominant hero panel. If you only have room for one balanced split, make AFTER take ≥60% of the total width — non-negotiable.\n- LAYOUT: BEFORE on the LEFT (smaller, ≈30-40% width) | AFTER on the RIGHT (larger, ≈60-70% width).\n- BEFORE: PERSON A looking frustrated, WITHOUT the product. Only A in scene.\n- AFTER: SAME PERSON A looking happy, USING the product. Only A in scene.\n- B is NOT in this image at all.';
      case 'comp':return '🔒 LAYOUT OVERRIDE — READ FIRST, OVERRIDES ANY CONFLICTING TEXT BELOW 🔒\n- SUBSTITUTE/generic is on the LEFT half. OUR product is on the RIGHT half. Do NOT swap.\n- LEFT/SUBSTITUTE side: PERSON A (SAME face as the right side — keep face identity consistent across both halves) holding/using the typical NON-CUSTOM ALTERNATIVE for this product category (the generic, plain version shoppers settle for — NOT a same-category branded rival). Person A wears a frustrated / unimpressed / underwhelmed expression on this side. Dull/grey scene, low saturation.\n- RIGHT/OUR side: SAME PERSON A using our product, now bright, vibrant, happy. Same face, same person — only mood + product differ between the two halves.\n- COMPARISON ROWS (CRITICAL): each criterion = ONE row with THREE elements: (1) a FLAT 2D ICON metaphor that REPRESENTS the criterion (e.g. microphone for "Voice Assistant", smart-home/house for "Smart Home", motion-wave for "Motion Sensor", thermometer for "Temp Sensor", padlock for "Privacy", coil/spring for "Anti-Slip", shield for "Durable" — pick a metaphor that visually MEANS the criterion), (2) ✗ on LEFT (substitute) or ✓ on RIGHT (ours) — tick/cross matching the side, (3) the short label (≤4 words). The SAME criterion icon appears on BOTH sides at the SAME position — only the ✓/✗ differs. NEVER use only naked ✓/✗ without a meaning-icon next to it.\n- Icons are FLAT 2D modern UI pictograms (Lucide/Feather/Heroicons/Material aesthetic), single-tone or 2-tone, BIG and clearly readable. NO 3D rendering, NO glossy/metallic fill, NO bevel/emboss, NO drop shadow on the glyph itself. NOT tiny stickers, NOT thin barely-visible outlines either — clean and bold.\n- TRANSITION ICON (REQUIRED): a bold FLAT arrow (→ or ➜) pointing FROM the LEFT (substitute) TOWARD the RIGHT (ours), OR a clean circular "VS" badge centered on the dividing line. ~8-12% frame height. Flat 2D, no 3D bevel.';
      case 'feat':return (hasB
        ?'- PERSON A (MAIN USER) interacting with product in foreground.\n- PERSON B (BENEFICIARY) in background or side — watching, enjoying the result passively, NOT touching product. Both faces must stay distinct throughout.'
        :'- PERSON A (MAIN USER) interacting with product. Feature callouts point to product parts.');
      case 'detail':return '- PERSON A holding/operating the product in close-up framing. Only 1 person in scene.';
      case 'guide':return '- PERSON A (INSTALLER) performing each installation step across the 3-4 panels. Same person throughout — no B.';
    }
  }else{
    switch(imageType){
      case 'usp': return '- USP = HERO LIFESTYLE + INFOGRAPHIC CALLOUTS combined. Show PERSON A (RECEIVER) wearing or holding the customized product as the central hero (50-60% of frame). The personalization (name/photo) on the product must be clearly readable. 3-4 USP callouts (FLAT 2D modern UI icon + 2-3 word label like "Your Photo" / "Your Name" / "Premium Material" / "Perfect Gift", optionally inside a clean rounded pill) arranged AROUND the hero in negative space (not overlapping the person/product). ONE headline at top (≤7 words), FLAT 2D bold solid-color (NO 3D bevel, NO emboss, NO chrome). Only 1 person (no Person B in USP).';
      case 'ba':  return (function(){
        var baMode='receiver';try{var m=document.getElementById('wfBaMode');if(m&&m.value)baMode=m.value;}catch(e){}
        var common='🔒 SIZE OVERRIDE — READ FIRST 🔒\n- HARD RULE: BEFORE panel MUST be visibly SMALLER than AFTER. Width ratio ≈ 30-40% (BEFORE) : 60-70% (AFTER). NEVER 50/50, NEVER BEFORE bigger than AFTER. AFTER is always the dominant hero panel. If you only have room for one balanced split, make AFTER take ≥60% of the total width — non-negotiable.\n- LAYOUT: BEFORE on the LEFT (smaller, ≈30-40% width) | AFTER on the RIGHT (larger, ≈60-70% width).\n- SAME SCENE: BEFORE and AFTER share IDENTICAL setting, background, props, camera angle, lighting, color palette. They are two moments of the SAME scene at different framing sizes.\n- ONLY 2 things differ between halves: (1) emotional state of the person(s), (2) presence of the product + the second person. Do NOT change setting, lighting, or saturation between halves.';
        if(baMode==='giver'){
          return common
            +'\n- BEFORE: PERSON B (GIFT GIVER) ALONE in the scene, looking STUCK / FRUSTRATED / overwhelmed — staring at a phone or laptop, head in hands, surrounded by browsing tabs / generic gift options, clearly cannot think of the right gift. NO product anywhere. NO Person A in BEFORE.'
            +'\n- AFTER: SAME scene, but now BOTH PERSON B (GIVER) and PERSON A (RECEIVER) present together. Giver presents the customized product to the receiver, receiver holds/wears it. BOTH faces clearly visible, CLEARLY DIFFERENT faces, both happy/joyful. Product visible.';
        }
        // default: receiver-pain
        return common
          +'\n- BEFORE: PERSON A (RECEIVER) ALONE in the scene, SAD/disappointed/uninspired expression, longing for something special. NO product in the frame. NO Person B in BEFORE.'
          +'\n- AFTER: SAME scene, but now BOTH PERSON A (RECEIVER) and PERSON B (GIVER) present together. Giver hands the customized product to the receiver, or smiles beside them. Receiver wears/holds the product, beaming with joy. BOTH faces clearly visible, CLEARLY DIFFERENT faces, both happy.';
      })();
      case 'comp':return '🔒 LAYOUT OVERRIDE — READ FIRST, OVERRIDES ANY CONFLICTING TEXT BELOW 🔒\n- SUBSTITUTE/generic is on the LEFT half. OUR product is on the RIGHT half. Do NOT swap.\n- LEFT/SUBSTITUTE side: PERSON A (SAME face as the right side — keep face identity consistent across both halves) holding the typical NON-CUSTOM ALTERNATIVE for this product category (e.g. plain blank topper, unprinted pillow, blank mug — NOT a branded rival of the same custom category). Person A wears an underwhelmed / unenthusiastic / disappointed expression on this side. Dull/grey scene, low saturation.\n- RIGHT/OUR side: SAME PERSON A with our custom-printed product, now happy, vibrant, smiling. Same face, same person — only mood + product differ between the two halves.\n- COMPARISON ROWS (CRITICAL): each criterion = ONE row with THREE elements: (1) a FLAT 2D ICON metaphor that REPRESENTS the criterion (e.g. camera for "Photo Print", brush/palette for "Custom Design", heart for "Personal Touch", gem for "Premium Quality", gift-box for "Perfect Gift" — pick a metaphor that visually MEANS the criterion), (2) ✗ on LEFT (substitute) or ✓ on RIGHT (ours) — tick/cross matching the side, (3) the short label (≤4 words). The SAME criterion icon appears on BOTH sides at the SAME position — only the ✓/✗ differs. NEVER use only naked ✓/✗ without a meaning-icon next to it.\n- Icons are FLAT 2D modern UI pictograms (Lucide/Feather/Heroicons/Material aesthetic), single-tone or 2-tone, BIG and clearly readable. NO 3D rendering, NO glossy/metallic fill, NO bevel/emboss, NO drop shadow on the glyph. NOT tiny stickers, NOT barely-visible thin outlines — clean and bold.\n- TRANSITION ICON (REQUIRED): a bold FLAT arrow (→ or ➜) pointing FROM the LEFT (substitute) TOWARD the RIGHT (ours), OR a clean circular "VS" badge centered on the dividing line. ~8-12% frame height. Flat 2D, no 3D bevel.';
      case 'feat':return (hasB
        ?'- PERSON A (RECEIVER) wearing/using the customized product as primary subject.\n- PERSON B (GIVER) optionally nearby smiling, not wearing the product. Faces must be clearly different.'
        :'- PERSON A (RECEIVER) wearing/using the customized product. Feature callouts point to product parts.');
      case 'detail':return '- PERSON A (RECEIVER) holding the customized product in close-up. Only 1 person.';
      case 'guide':return (hasB
        ?'- STEP 1 & STEP 2: PERSON B (GIVER) uploading photo / designing the customization on phone/laptop.\n- STEP 3: PERSON A (RECEIVER) receiving the finished customized gift, happy expression. A and B MUST have different faces.'
        :'- STEP 1-2: a GIVER person (different face, generated fresh) uploads/designs. STEP 3: PERSON A (RECEIVER) receives the finished gift.');
    }
  }
  return '';
}

function _wfGetRefImagesForType(imageType){
  // Order matters: product first, then Person A, then Person B
  var refs=[];
  if(_wfProductDataUrl)refs.push(_wfProductDataUrl);
  if(_wfPersonADataUrl)refs.push(_wfPersonADataUrl);
  if(_wfPersonBDataUrl)refs.push(_wfPersonBDataUrl);
  return refs;
}

function wfGenSingle(key){
  var promptEl=document.getElementById('wfPrompt_'+key);
  var prompt=promptEl?promptEl.value.trim():'';
  if(!prompt){alert('No prompt for '+key+'. Go to Step B4 first.');return}
  var container=document.getElementById('wfImg_'+key);
  container.innerHTML='<div style="color:#fbbf24;font-size:10px">Generating...</div>';
  var refs=_wfGetRefImagesForType(key);
  var colorRule=_wfHeadlineColorRule({isAplus:false, isFBA:_wfProductType==='fba', imageType:key});
  prompt=_wfRefPrefix(key)+prompt;
  _wfCallImageAPI(prompt+_wfConfigSuffix()+colorRule+_wfStyleLock(),function(err,dataUrl){
    if(err){container.innerHTML='<div style="color:#fca5a5;font-size:9px;padding:8px">'+err+'</div>';return}
    container.innerHTML='<img src="'+dataUrl+'" style="width:100%;height:100%;object-fit:contain;border-radius:4px">';
    _wfGeneratedImages[key]=dataUrl;
    wfUpdateGallery();
  },refs,null,{quality:'high'});
}

function wfToggleEdit(key){
  var el=document.getElementById('wfEdit_'+key);
  if(!el)return;
  el.style.display=el.style.display==='none'?'block':'none';
}

function wfEditImage(key){
  var editPrompt=document.getElementById('wfEditPrompt_'+key).value.trim();
  if(!editPrompt){return}
  var basePrompt=document.getElementById('wfPrompt_'+key);
  var base=basePrompt?basePrompt.value.trim():'';
  var hasOldImg=!!_wfGeneratedImages[key];
  var editPrefix=hasOldImg?'I am providing the PREVIOUS version of this image as the FIRST reference. Keep the same overall composition, layout, and style — only apply the edits I describe.\n\n':'';
  var fullPrompt=editPrefix+_wfRefPrefix(key)+base+'\n\nADDITIONAL EDITS: '+editPrompt;
  var container=document.getElementById('wfImg_'+key);
  container.innerHTML='<div style="color:#fbbf24;font-size:10px">Re-generating...</div>';
  var refs=_wfGetRefImagesForType(key);
  if(hasOldImg)refs=[_wfGeneratedImages[key]].concat(refs);
  var colorRule=_wfHeadlineColorRule({isAplus:false, isFBA:_wfProductType==='fba', imageType:key});
  _wfCallImageAPI(fullPrompt+_wfConfigSuffix()+colorRule+_wfStyleLock(),function(err,dataUrl){
    if(err){container.innerHTML='<div style="color:#fca5a5;font-size:9px;padding:8px">'+err+'</div>';return}
    container.innerHTML='<img src="'+dataUrl+'" style="width:100%;height:100%;object-fit:contain;border-radius:4px">';
    _wfGeneratedImages[key]=dataUrl;
    wfUpdateGallery();
  },refs,null,{quality:'high'});
}

function wfGenerateAllImages(){
  var status=document.getElementById('wfGenAllStatus');
  var total=0,done=0;
  WF_IMG_KEYS.forEach(function(key){
    var promptEl=document.getElementById('wfPrompt_'+key);
    if(promptEl&&promptEl.value.trim())total++;
  });
  if(!total){status.innerHTML='<span style="color:#fca5a5">No prompts found. Complete Step B4 first.</span>';return}
  status.innerHTML='<span style="color:#fbbf24">Generating 0/'+total+'...</span>';
  WF_IMG_KEYS.forEach(function(key){
    var promptEl=document.getElementById('wfPrompt_'+key);
    if(!promptEl||!promptEl.value.trim())return;
    var container=document.getElementById('wfImg_'+key);
    container.innerHTML='<div style="color:#fbbf24;font-size:10px">Generating...</div>';
    var refs=_wfGetRefImagesForType(key);
    var colorRule=_wfHeadlineColorRule({isAplus:false, isFBA:_wfProductType==='fba', imageType:key});
    _wfCallImageAPI(_wfRefPrefix(key)+promptEl.value.trim()+_wfConfigSuffix()+colorRule+_wfStyleLock(),function(err,dataUrl){
      done++;
      status.innerHTML='<span style="color:#fbbf24">Generating '+done+'/'+total+'...</span>';
      if(err){container.innerHTML='<div style="color:#fca5a5;font-size:9px;padding:8px">'+err+'</div>';}
      else{
        container.innerHTML='<img src="'+dataUrl+'" style="width:100%;height:100%;object-fit:contain;border-radius:4px">';
        _wfGeneratedImages[key]=dataUrl;
      }
      if(done>=total){
        status.innerHTML='<span style="color:#6ee7b7">All done! '+Object.keys(_wfGeneratedImages).length+' images generated.</span>';
        wfUpdateGallery();
      }
    },refs,null,{quality:'high'});
  });
}

// ═══════════════════════════════════════════════════════════════
// SEND TO FLOW EXTENSION (zecom-product-swap on labs.google/fx/tools/flow)
// ═══════════════════════════════════════════════════════════════
// Bridges into the extension's PUSH_PROMPTS API (bridge.js content script).
// Pipeline mirrors B2→B5:
//   refPrompts[] = 2 person prompts → Flow generates 2 person images (no refs)
//   inputImages[] = product image data URL → pre-supplied ref
//   prompts[] = 6 listing prompts → run with [product + personA + personB] attached
var _wfFlowExtReady=false;
window.addEventListener('message',function(e){
  if(e.source===window&&e.data&&e.data.__zps_ready)_wfFlowExtReady=true;
});

function wfSendToFlowExtension(){
  var status=document.getElementById('wfGenAllStatus');
  function setStatus(html){if(status)status.innerHTML=html}

  if(!_wfProductDataUrl){
    alert('B3: chưa có ảnh sản phẩm. Generate hoặc upload product image ở B3 trước.');
    setStatus('<span style="color:#fca5a5">B3: thiếu product image</span>');
    return;
  }

  // PERSON HANDLING:
  // - If B2 already has the person image generated → send it as inputImages
  //   (Flow uploads directly, no re-gen).
  // - If only the prompt is filled (no image yet) → send via refPrompts so
  //   Flow generates the person first, then captures it as ref.
  // - Each slot (A & B) is independent.
  var pa=document.getElementById('wfPersonPromptA');
  var pb=document.getElementById('wfPersonPromptB');
  var pAtext=pa?pa.value.trim():'';
  var pBtext=pb?pb.value.trim():'';

  var inputImages=[{name:'product.png',url:_wfProductDataUrl}];
  var refPrompts=[];
  var personSummary=[];

  if(_wfPersonADataUrl){
    inputImages.push({name:'personA.png',url:_wfPersonADataUrl});
    personSummary.push('A=image');
  }else if(pAtext){
    refPrompts.push(pAtext);
    personSummary.push('A=gen');
  }else{
    alert('B2: Person A cần có ảnh hoặc prompt.');
    setStatus('<span style="color:#fca5a5">B2: thiếu Person A</span>');
    return;
  }

  if(_wfPersonBDataUrl){
    inputImages.push({name:'personB.png',url:_wfPersonBDataUrl});
    personSummary.push('B=image');
  }else if(pBtext){
    refPrompts.push(pBtext);
    personSummary.push('B=gen');
  }else{
    alert('B2: Person B cần có ảnh hoặc prompt.');
    setStatus('<span style="color:#fca5a5">B2: thiếu Person B</span>');
    return;
  }

  // Wrap mỗi B4 prompt với COMPACT variants (Flow path): refPrefixFlow + B4 + aspect + colorRule + styleLockFlow.
  // Compact variants cắt ~70% chars để tránh crash Flow textbox khi paste prompt dài.
  var listingCfg=getImageConfig();
  var listingAspect=listingCfg.aspectRatio||'1:1';
  var listingAspectRule='\n\nASPECT RATIO: '+listingAspect+(listingAspect==='1:1'?' (square)':' (landscape/portrait per ratio)')+'. Compose the entire scene to fit this aspect exactly — do NOT default to square if the ratio is different.\n';
  var listingPrompts=[];
  var missing=[];
  for(var i=0;i<WF_IMG_KEYS.length;i++){
    var key=WF_IMG_KEYS[i];
    var el=document.getElementById('wfPrompt_'+key);
    var t=el?el.value.trim():'';
    if(!t){missing.push(WF_IMG_LABELS[key]);continue}
    var colorRule=_wfHeadlineColorRule({isAplus:false, isFBA:_wfProductType==='fba', imageType:key});
    listingPrompts.push(_wfRefPrefixFlow(key)+t+listingAspectRule+colorRule+_wfStyleLockFlow());
  }
  if(missing.length){
    alert('B4: thiếu prompt cho: '+missing.join(', ')+'. Chạy "Generate All Prompts" hoặc nhập tay trước.');
    setStatus('<span style="color:#fca5a5">B4: thiếu '+missing.length+' prompt(s)</span>');
    return;
  }

  // A+ Content — nếu textarea A+ desktop nào có nội dung thì gen kèm.
  // Dùng wrap compact giống listing để Flow không crash. Nếu user đã pre-merge
  // bản FULL (có _WF_APLUS_FULL_MARKER) thì gửi as-is, không re-wrap.
  var aplusCount=0;
  if(typeof WF_APLUS_B4_MAP!=='undefined'){
    for(var ai=0;ai<WF_APLUS_B4_MAP.length;ai++){
      var aEl=document.getElementById('wfAplusBasePrompt_'+ai);
      var aText=aEl?aEl.value.trim():'';
      if(!aText)continue;
      if(typeof _WF_APLUS_FULL_MARKER!=='undefined' && aText.indexOf(_WF_APLUS_FULL_MARKER)>=0){
        listingPrompts.push(aText);
      }else{
        var aB4Key=WF_APLUS_B4_MAP[ai].key;
        var aRefType=ai===0?'pain':(aB4Key||'detail');
        var aColorRule=_wfHeadlineColorRule({isAplus:true, isFBA:_wfProductType==='fba', aplusIdx:ai});
        // A+ desktop = 2.44:1 ultra-wide banner (1464×600). Ép aspect mạnh vì Nano Banana hay
        // default về 1:1 hoặc 16:9. Mobile derived sau ở Flow setting nếu cần.
        var aplusAspectRule='\n\nASPECT RATIO: 2.44:1 ultra-wide landscape banner (≈1464×600). Compose ALL content horizontally across the full width — text and graphics spread wide, NOT stacked vertically. NEVER output square (1:1), NEVER portrait, NEVER 16:9. If your default would be 1:1 or 16:9, OVERRIDE for this image.\n';
        listingPrompts.push(_wfRefPrefixFlow(aRefType)+aText+aplusAspectRule+aColorRule+_wfStyleLockFlow());
      }
      aplusCount++;
    }
  }

  var payload={
    __zps:true,
    type:'PUSH_PROMPTS',
    refPrompts:refPrompts,
    prompts:listingPrompts,
    inputImages:inputImages,
  };

  var ackTimer=setTimeout(function(){
    setStatus('<span style="color:#fbbf24">⏳ Đã post message — chưa có ack. Cài Zecom Product Swap extension chưa? (bridge ready='+_wfFlowExtReady+')</span>');
  },2000);

  function onAck(e){
    if(e.source!==window||!e.data||!e.data.__zps_ack)return;
    if(e.data.type!=='PUSH_PROMPTS')return;
    clearTimeout(ackTimer);
    window.removeEventListener('message',onAck);
    if(e.data.ok){
      var r=(e.data.response)||{};
      setStatus('<span style="color:#6ee7b7">✓ Đã đẩy sang Flow — session '+(r.sessionId||'?')+' ('+personSummary.join(',')+', '+(r.refCount||0)+' gen-ref + '+(r.inputCount||0)+' input + '+(r.promptCount||0)+' listing)</span>');
    }else{
      setStatus('<span style="color:#fca5a5">✗ Extension báo lỗi: '+(e.data.error||'unknown')+'</span>');
    }
  }
  window.addEventListener('message',onAck);

  var listingOnly=listingPrompts.length-aplusCount;
  var aplusNote=aplusCount?(' + '+aplusCount+' A+'):'';
  setStatus('<span style="color:#fbbf24">Đang gửi → Flow ('+personSummary.join(', ')+', '+listingOnly+' listing'+aplusNote+')...</span>');
  window.postMessage(payload,'*');
}

var WF_IMG_LABELS={usp:'USP',ba:'Before-After',comp:'Comparison',feat:'Features/Benefits',detail:'Product Details',guide:'Custom Guide'};

function wfUpdateGallery(){
  var grid=document.getElementById('wfGalleryGrid');
  if(!Object.keys(_wfGeneratedImages).length)return;
  var html='';
  WF_IMG_KEYS.forEach(function(key){
    if(!_wfGeneratedImages[key])return;
    html+='<div style="background:#0f172a;border:1px solid #334155;border-radius:8px;overflow:hidden">';
    html+='<img src="'+_wfGeneratedImages[key]+'" style="width:100%;aspect-ratio:1;object-fit:contain;background:#1e293b">';
    html+='<div style="padding:8px;display:flex;justify-content:space-between;align-items:center">';
    html+='<span style="font-size:10px;font-weight:700;color:#fbbf24">'+WF_IMG_LABELS[key]+'</span>';
    html+='<button onclick="wfDownloadSingle(\''+key+'\')" style="background:#1e293b;color:#94a3b8;border:1px solid #334155;padding:3px 8px;border-radius:4px;font-size:9px;cursor:pointer">Download</button>';
    html+='</div></div>';
  });
  grid.innerHTML=html;
}

function wfDownloadSingle(key){
  if(!_wfGeneratedImages[key])return;
  var cfg=getImageConfig();
  var ext='png';
  if(cfg.outputFormat==='image/jpeg')ext='jpg';
  else if(cfg.outputFormat==='image/webp')ext='webp';
  var a=document.createElement('a');
  a.href=_wfGeneratedImages[key];
  a.download='listing_'+key+'.'+ext;
  a.click();
}

function _dataUrlToBlob(dataUrl){
  var match=dataUrl.match(/^data:([^;]+);base64,(.+)$/);
  if(!match)return null;
  var bytes=atob(match[2]);
  var arr=new Uint8Array(bytes.length);
  for(var i=0;i<bytes.length;i++)arr[i]=bytes.charCodeAt(i);
  return new Blob([arr],{type:match[1]});
}

function _getFileExt(){
  var cfg=getImageConfig();
  if(cfg.outputFormat==='image/jpeg')return 'jpg';
  if(cfg.outputFormat==='image/webp')return 'webp';
  return 'png';
}

function wfDownloadAll(){
  if(typeof JSZip==='undefined'){
    alert('JSZip not loaded. Please reload page.');return;
  }
  var zip=new JSZip();
  var ext=_getFileExt();
  var count=0;

  // Listing images (B5)
  var listingFolder=zip.folder('listing_images');
  WF_IMG_KEYS.forEach(function(key,i){
    if(!_wfGeneratedImages[key])return;
    var blob=_dataUrlToBlob(_wfGeneratedImages[key]);
    if(blob){listingFolder.file((i+1)+'_'+WF_IMG_LABELS[key].replace(/[\s\/]+/g,'_')+'.'+ext,blob);count++}
  });

  // A+ desktop
  var aplusDeskFolder=zip.folder('aplus_desktop');
  for(var i=0;i<WF_APLUS_B4_MAP.length;i++){
    if(!_wfAplusImages.desk[i])continue;
    var blob=_dataUrlToBlob(_wfAplusImages.desk[i]);
    if(blob){aplusDeskFolder.file((i+1)+'_'+WF_APLUS_B4_MAP[i].name.replace(/[\s\/]+/g,'_')+'_desktop.'+ext,blob);count++}
  }

  // A+ mobile
  var aplusMobFolder=zip.folder('aplus_mobile');
  for(var i=0;i<WF_APLUS_B4_MAP.length;i++){
    if(!_wfAplusImages.mob[i])continue;
    var blob=_dataUrlToBlob(_wfAplusImages.mob[i]);
    if(blob){aplusMobFolder.file((i+1)+'_'+WF_APLUS_B4_MAP[i].name.replace(/[\s\/]+/g,'_')+'_mobile.'+ext,blob);count++}
  }

  if(!count){alert('No images to download. Generate images first.');return}

  zip.generateAsync({type:'blob'}).then(function(content){
    var a=document.createElement('a');
    a.href=URL.createObjectURL(content);
    a.download='listing_images_'+new Date().toISOString().slice(0,10)+'.zip';
    a.click();
    URL.revokeObjectURL(a.href);
  });
}

// ═══════════════════════════════════════════════════════════════
// A+ CONTENT IMAGE GENERATION (970x600 / 1940x1200 for retina)
// ═══════════════════════════════════════════════════════════════

// A+ Content: 6 images per FBA A+ script (Pain → Solution+Functions → Paradise → Close-up → Installation → Warranty/Care)
var _wfAplusImages={desk:[],mob:[]};
// Maps A+ index to B4 prompt key (slot 5 = warranty/care — no B4 base)
var WF_APLUS_B4_MAP=[
  {key:'ba',name:'Pain'},
  {key:'usp',name:'Solution_Functions'},
  {key:'feat',name:'Paradise_Benefits'},
  {key:'detail',name:'Close-up_Details'},
  {key:'guide',name:'Installation_Guide'},
  {key:null,name:'Warranty_Care'}
];

function _wfCallAplusImageAPI(prompt,aspectRatio,callback){
  var cfg=getImageConfig();
  var model=cfg.modelImageGen||'gemini-3.1-flash-image-preview';
  if(model.startsWith('seedream')){
    var aplusRefs=_wfGetRefImagesForType('feat');
    _seedreamCall({
      model:model,
      prompt:prompt,
      refs:aplusRefs||[],
      size:_seedreamSize(aspectRatio||'auto','2K'),
      watermark:false,
      n:1,
      arkKey:cfg.arkKey
    },callback);
    return;
  }
  if(model.startsWith('imagen')){
    if(!cfg.geminiKey){callback('Error: Gemini API key not set');return}
    fetch('https://generativelanguage.googleapis.com/v1beta/models/'+model+':predict?key='+cfg.geminiKey,{
      method:'POST',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({instances:[{prompt:prompt}],parameters:{sampleCount:1,aspectRatio:aspectRatio}})
    }).then(function(r){return r.json()}).then(function(d){
      if(d.predictions&&d.predictions[0]){
        _trackApiUsage({model:model,kind:'image',cost:_imageCost(model,1),n:1});
        callback(null,'data:image/png;base64,'+d.predictions[0].bytesBase64Encoded);
      }
      else callback('API error: '+(d.error&&d.error.message||JSON.stringify(d)));
    }).catch(function(e){callback('Network error: '+(e&&e.message||String(e)))});
  }else if(model.startsWith('gemini')){
    if(!cfg.geminiKey){callback('Error: Gemini API key not set');return}
    // A+ Content: 2K + prompt enforces exact resolution. Omit aspectRatio when 'auto' to let prompt control it
    var imgCfg={imageSize:'2K'};
    if(aspectRatio&&aspectRatio!=='auto')imgCfg.aspectRatio=aspectRatio;
    var genConfig={responseModalities:['IMAGE'],imageConfig:imgCfg};
    var contentParts=[{text:prompt}];
    var refs=_wfGetRefImagesForType('feat');
    if(refs&&refs.length){
      refs.forEach(function(dataUrl){
        if(!dataUrl||typeof dataUrl!=='string')return;
        var match=dataUrl.match(/^data:([^;]+);base64,(.+)$/);
        if(match){contentParts.push({inlineData:{mimeType:match[1],data:match[2]}})}
      });
    }
    var reqBody;
    try{reqBody=JSON.stringify({contents:[{parts:contentParts}],generationConfig:genConfig})}
    catch(e){callback('Error: image data too large');return}
    fetch('https://generativelanguage.googleapis.com/v1beta/models/'+model+':generateContent?key='+cfg.geminiKey,{
      method:'POST',headers:{'Content-Type':'application/json'},body:reqBody
    }).then(function(r){return r.json()}).then(function(d){
      var cand=d.candidates&&d.candidates[0];
      var parts=cand&&cand.content&&cand.content.parts;
      if(parts&&parts.length){
        for(var i=0;i<parts.length;i++){
          if(parts[i].inlineData){
            _trackApiUsage({model:model,kind:'image',cost:_imageCost(model,1),n:1});
            callback(null,'data:'+parts[i].inlineData.mimeType+';base64,'+parts[i].inlineData.data);return
          }
        }
        callback('No image in response. Finish reason: '+(cand.finishReason||'unknown'));
      }else{
        var reason=cand&&(cand.finishReason||cand.safetyRatings&&'safety block');
        callback('API error: '+(reason?'Blocked ('+reason+')':(d.error&&d.error.message)||JSON.stringify(d).substring(0,200)));
      }
    }).catch(function(e){callback('Network error: '+(e&&e.message||String(e)))});
  }else{
    var _ak=_imgApiKey(model,cfg);
    if(!_ak){callback('Error: '+_imgKeyLabel(model)+' API key not set');return}
    var size=aspectRatio==='4:3'?'1024x1024':'1792x1024';
    var aplusRefs=_wfGetRefImagesForType('feat');
    var hasRefs=aplusRefs&&aplusRefs.length&&model.indexOf('gpt-image')===0;
    if(hasRefs){
      var fd=new FormData();
      fd.append('model',_imgRealModel(model));
      fd.append('prompt',prompt);
      fd.append('n','1');
      fd.append('size',size);
      var added=0;
      for(var i=0;i<aplusRefs.length;i++){
        var du=aplusRefs[i];
        if(!du||typeof du!=='string')continue;
        var m=du.match(/^data:([^;]+);base64,(.+)$/);
        if(!m)continue;
        try{
          var bin=atob(m[2]);var arr=new Uint8Array(bin.length);
          for(var j=0;j<bin.length;j++)arr[j]=bin.charCodeAt(j);
          var ext=m[1]==='image/jpeg'?'jpg':m[1]==='image/webp'?'webp':'png';
          fd.append('image[]',new Blob([arr],{type:m[1]}),'ref'+i+'.'+ext);
          added++;
        }catch(e){}
      }
      if(!added){callback('Error: could not encode reference images');return}
      fetch(_imgEditUrl(model),{
        method:'POST',headers:{'Authorization':'Bearer '+_ak},body:fd
      }).then(function(r){return r.json()}).then(function(d){
        if(d.data&&d.data[0]&&d.data[0].b64_json){
          _trackApiUsage({model:model,kind:'image',cost:_imageCost(model,1),n:1});
          callback(null,'data:image/png;base64,'+d.data[0].b64_json);
        }
        else callback('API error: '+(d.error&&d.error.message||JSON.stringify(d).substring(0,200)));
      }).catch(function(e){callback('Network error: '+(e&&e.message||String(e)))});
    }else{
      fetch(_imgGenUrl(model),{
        method:'POST',headers:{'Content-Type':'application/json','Authorization':'Bearer '+_ak},
        body:JSON.stringify({model:_imgRealModel(model),prompt:prompt,n:1,size:size,response_format:'b64_json'})
      }).then(function(r){return r.json()}).then(function(d){
        if(d.data&&d.data[0]){
          _trackApiUsage({model:model,kind:'image',cost:_imageCost(model,1),n:1});
          callback(null,'data:image/png;base64,'+d.data[0].b64_json);
        }
        else callback('API error: '+(d.error&&d.error.message||JSON.stringify(d)));
      }).catch(function(e){callback('Network error: '+(e&&e.message||String(e)))});
    }
  }
}

// FBA A+ content narrative — follows the standard 6-image FBA A+ script.
// EVERY narrative explicitly enforces the 7 mandatory analysis elements:
// (1) Mục đích / PURPOSE, (2) Bối cảnh / SETTING, (3) Background, (4) Màu sắc / COLORS,
// (5) Bố cục / COMPOSITION, (6) Visual element, (7) Text & sub-text.
var WF_APLUS_FBA_NARRATIVE={
  0: '🔒 IMAGE 1 — PAIN ONLY 🔒 (CRITICAL FORMAT — single pain frame, NOT a Before-After collage):\n'
    +'⚠️ HARD FORMAT RULE — READ FIRST:\n'
    +'• This image is ONE single frame showing ONLY the BEFORE/PAIN state. NO "AFTER" side. NO split frame. NO Before/After labels. NO transformation collage.\n'
    +'• NO product appears anywhere in this image. NO happy version of the person. NO solution shown.\n'
    +'• If you see any urge to add a happy/after/transformation half — DO NOT. The pain image stands alone; the AFTER lives in a separate later image.\n'
    +'• The whole frame is ONE consistent pain scene: ONE person + ONE painful environment, fully desaturated / B&W / cold-toned.\n\n'
    +'Render this image with the 7 mandatory elements explicit:\n'
    +'(1) PURPOSE: convey the customer\'s daily pain so the viewer feels the discomfort/frustration and recognises themselves. ONE pain moment only.\n'
    +'(2) SETTING: a real everyday location where the pain occurs, matching the product category (bathroom, kitchen, bedroom, office, garage, etc.). Single setting.\n'
    +'(3) BACKGROUND: fully desaturated / B&W / cold grey tones. Dim lighting, subtle vignette. Add chaos cues — clutter, mess, broken/cheap items in the environment. Background fills the entire frame, NOT just one half.\n'
    +'(4) COLORS: monochrome — black / white / cold grey. Very low saturation throughout the WHOLE frame. NO warm colors, NO product color anywhere (product is absent).\n'
    +'(5) COMPOSITION: Person A is the focal point at the center or one side, with the messy/painful environment around them. NO product anywhere in the frame. NO second "after" half. The whole 1464×600 (desktop) or 600×450 (mobile) frame is ONE pain scene end-to-end.\n'
    +'(6) VISUAL ELEMENT: PERSON A (MAIN USER / RECEIVER — the referenced B2 face from the attached reference photo, NOT a different generated face) appears ALONE in the frame. EXPRESSION (MILD ONLY): bored / uninterested / mildly dissatisfied / lacking-something-special — faint frown, blank stare, casual chin-rest, fingers tapping, slight sigh, looking out a window — gentle low-energy mood. ABSOLUTELY NOT crying, NOT anguished, NOT head-in-hands grief, NOT sobbing, NOT bereaved. Subtle body language only: relaxed slump, casual posture. NO Person B. Show the pain through quiet body language + the surrounding underwhelming props.\n'
    +'(7) TEXT & SUB-TEXT: ONE headline (top, large bold, high-contrast Montserrat sans-serif) = a clear pain statement (e.g. "When [activity] Becomes a Daily Struggle"). Optionally ONE sub-text (smaller, lower) = empathy line. NO "Before" / "After" labels anywhere. NO product callouts. ALL TEXT IN ENGLISH ONLY.',

  1: 'IMAGE 2 — PRODUCT IS THE SOLUTION (introduce the product visually — TITLE-ONLY, no icon-label callouts). Render this image with the 7 mandatory elements explicit:\n'
    +'(1) PURPOSE: introduce the product as the perfect solution — show the product clearly as the visual hero. NO icon-with-label callouts on the image. Communicate function/benefit through the visual scene + the ONE headline title, NOT through labelled icons.\n'
    +'(2) SETTING: product placed at the center as the hero. Studio-clean professional setting consistent with category (no chaos, no pain cues).\n'
    +'(3) BACKGROUND: bright, premium, professional — similar to a hero product shot. Light gradient or subtle texture; nothing distracting.\n'
    +'(4) COLORS: bright, clean, premium palette (white / cream / soft brand accent). High saturation on the product, neutral on the background.\n'
    +'(5) COMPOSITION: product centered and dominant. Optionally 1-2 visual icon accents arranged around the product (purely visual, NO text labels next to icons). The composition is clean and product-hero — no infographic chaos.\n'
    +'(6) VISUAL ELEMENT: Only Person A (MAIN USER / INSTALLER) — curious, satisfied expression, beginning to use the product. Or product alone if the scene reads cleaner. Optional visual icon accents (waterproof drop, anti-slip motif, etc.) WITHOUT text labels.\n'
    +'(7) TEXT — TITLE ONLY: ONE headline = solution statement (e.g. "Meet Your New [category]" or "The Smarter Way to [activity]"). Headline is the SOLE text on the image. NO sub-line, NO function labels, NO benefit descriptions, NO icon captions. ALL TEXT IN ENGLISH ONLY.',

  2: 'IMAGE 3 — PARADISE (emotional payoff — TITLE-ONLY, no benefit-label callouts). Render this image with the 7 mandatory elements explicit:\n'
    +'(1) PURPOSE: show the emotional transformation — how the customer feels and lives every day AFTER using the product. Make the viewer want this feeling THROUGH the visual scene + ONE headline. NO icon-with-label benefit callouts on the image.\n'
    +'(2) SETTING: a real everyday positive moment where the customer enjoys the result. Same category as Image 1\'s pain setting, but transformed.\n'
    +'(3) BACKGROUND: bright, warm, inviting. Soft light, gentle bokeh. Tied to positive outcomes — money/relationships/health.\n'
    +'(4) COLORS: warm vibrant palette (warm whites, soft golds, gentle pastels, or product brand accents). High saturation. Bright cinematic light.\n'
    +'(5) COMPOSITION: Person A is the focal point comfortably using the product. Optionally 1-2 BENEFICIARIES (Person B face + DIFFERENT generated faces — all clearly different from A) in the background enjoying the result (family, friend, guest, colleague). Visual emotion drives the composition — NO text-label callouts arranged around the scene.\n'
    +'(6) VISUAL ELEMENT: Person A — happy, confident, relaxed expression. Smile, calm posture, soft glance. Product visibly in use. Beneficiaries (optional) react positively in the same scene. Premium accent lighting on the product. NO icon-with-text benefit labels — let the visual scene communicate the emotional payoff.\n'
    +'(7) TEXT — TITLE ONLY: ONE headline = emotional payoff (e.g. "Engineered for Perfection", "Designed for the Life You Deserve"). Headline is the SOLE text on the image. NO sub-line, NO benefit labels, NO icon-paired text (no "Confidence" / "Freedom" / "Pride" / "Satisfaction" labels), NO callout boxes with words. ALL TEXT IN ENGLISH ONLY.',

  3: 'IMAGE 4 — CLOSE-UP DETAILS (feature callouts tied to specific product parts). Render this image with the 7 mandatory elements explicit:\n'
    +'(1) PURPOSE: zoom in on the product so the customer instantly understands premium build quality and where each feature lives on the product.\n'
    +'(2) SETTING: product is the hero — close-up angle. Person A optionally holding/interacting with it for scale; or product alone on a clean surface.\n'
    +'(3) BACKGROUND: bright, professional, similar to the hero product shot. Soft shadow under the product for a premium 3D feel.\n'
    +'(4) COLORS: bright clean palette, true product color rendition. Accent lines/dots in a single brand color for the callouts.\n'
    +'(5) COMPOSITION: product centered or 3/4 angle. Feature callouts arranged around the product, each with a short LINE pointing to the SPECIFIC product part it describes (e.g. Silicone Feet → chair legs, Hollow Design → seat surface, Double Storage Shelf → storage compartment).\n'
    +'(6) VISUAL ELEMENT: Only Person A (MAIN USER) optionally — close-up hands holding/touching the product part being highlighted. Sharp product details, premium edge highlights.\n'
    +'(7) TEXT & SUB-TEXT: Headline = "A Game-Changer for [Category]" or equivalent strong claim. Sub-text = "This is exactly what you needed!" Each callout has a 2-3 word feature label. ALL TEXT IN ENGLISH ONLY.',

  4: 'IMAGE 5 — INSTALLATION / SETUP GUIDE (3-4 numbered steps). Render this image with the 7 mandatory elements explicit:\n'
    +'(1) PURPOSE: reassure the customer the product is easy to set up — show every step visually so there is no doubt about ease of assembly.\n'
    +'(2) SETTING: clean indoor surface or workspace where the assembly happens. Minimal distractions.\n'
    +'(3) BACKGROUND: bright neutral panels (white/cream) split for each step. Step backgrounds may share a soft tint to read as one set.\n'
    +'(4) COLORS: clean white/cream + a single accent color for arrows/numbers/check marks. Product in true color.\n'
    +'(5) COMPOSITION: image divided into 3-4 panels (top-to-bottom or left-to-right). Each panel shows ONE assembly step with a number badge (1, 2, 3, 4). Use directional arrows between parts and a green check mark ✓ on completed steps.\n'
    +'(6) VISUAL ELEMENT: Only Person A (INSTALLER) — hands performing each step (attaching legs, sliding shelves, tightening screws, leveling feet). Show the action clearly with the relevant product part isolated.\n'
    +'(7) TEXT & SUB-TEXT: Headline = "Easy 3-Step Installation" (or 4-step if applicable). Sub-text = "No tools required, set up in minutes!" Each step has a short clear label (e.g. "Step 1: Attach the Legs"). ALL TEXT IN ENGLISH ONLY.',

  5: 'IMAGE 6 — WARRANTY / CARE GUIDE (how to maintain the product + warranty reassurance). Render this image with the 7 mandatory elements explicit:\n'
    +'(1) PURPOSE: build long-term trust — show how easy the product is to care for and reassure the customer with a warranty/quality promise.\n'
    +'(2) SETTING: clean indoor environment where care/cleaning typically happens. Or a "trust-badge" hero layout with the product centered.\n'
    +'(3) BACKGROUND: bright clean panels, similar tonal treatment to Image 5 so the set reads consistent. Soft trust-color accent (calm blue or green).\n'
    +'(4) COLORS: clean whites/creams + a single trust accent (deep blue or warm green). Product in true color.\n'
    +'(5) COMPOSITION: 3-4 panels for care steps OR one hero panel with warranty badge + 3 care icons around it. Each care step has icon + short label (e.g. wipe with damp cloth, avoid harsh chemicals, store dry).\n'
    +'(6) VISUAL ELEMENT: Only Person A optionally — hands gently wiping/maintaining the product. A WARRANTY BADGE / SHIELD ICON with text like "1-Year Warranty" prominently displayed. Care icons (cloth, water-drop, no-bleach, sun) clearly recognisable.\n'
    +'(7) TEXT & SUB-TEXT: Headline = "Built to Last — Easy to Care For" or "Backed by [N]-Year Warranty". Sub-text = short reassurance line ("We\'ve got your back."). Care steps each have a 2-3 word label. ALL TEXT IN ENGLISH ONLY.'
};

// User-imported per-image A+ scripts. When set, OVERRIDES B4 prompt + narrative for that slot.
var _wfAplusImports=[null,null,null,null,null,null];

// Marker that appears in every fully-merged A+ prompt — used to detect whether
// the B4 textarea content is a full merged prompt (use as-is, just swap size)
// or just a small "base hint" (let _wfComputeAplusPromptFresh wrap it).
var _WF_APLUS_FULL_MARKER='🔒 OUTPUT SIZE — HARD REQUIREMENT 🔒';

// Size blocks — exposed so the build/swap helpers can reuse them.
var _WF_APLUS_SIZE_DESK_FULL='🔒 OUTPUT SIZE — HARD REQUIREMENT 🔒\nDESKTOP ultra-wide banner. EXACT resolution: 1464 × 600 pixels (width × height). Aspect ratio: 2.44 : 1 (landscape, ≈21:9). Width MUST be ~2.44× height. This is an extremely wide panoramic image — compose ALL content horizontally across the full width. Text and graphics must be spread wide, NOT stacked vertically. NEVER output a square (1:1), NEVER output portrait (vertical), NEVER output 16:9 — only 2.44:1 landscape. If your default would be 1:1 or 16:9, OVERRIDE that default for this image.';
var _WF_APLUS_SIZE_MOB_FULL='🔒 OUTPUT SIZE — HARD REQUIREMENT 🔒\nMOBILE image. EXACT resolution: 600 × 450 pixels (width × height). Aspect ratio: 4 : 3 (landscape). Compact vertical-friendly composition for phone screens. All key elements centered and large enough to read on mobile. NEVER output a square or portrait — only 4:3 landscape.';
// Compact desktop / mobile blocks used in the imported-script branch
var _WF_APLUS_SIZE_DESK_IMPORTED='🔒 OUTPUT SIZE — HARD REQUIREMENT 🔒\nDESKTOP ultra-wide banner. EXACT resolution: 1464 × 600 pixels (width × height). Aspect ratio: 2.44 : 1 (landscape, ≈21:9). Width MUST be ~2.44× height. Compose ALL content horizontally across the full width. NEVER output a square (1:1), NEVER output portrait (vertical), NEVER output 16:9 — only 2.44:1 landscape. If your default would be 1:1 or 16:9, OVERRIDE that default for this image.';
var _WF_APLUS_SIZE_MOB_IMPORTED='🔒 OUTPUT SIZE — HARD REQUIREMENT 🔒\nMOBILE image. EXACT resolution: 600 × 450 pixels (width × height). Aspect ratio: 4 : 3 (landscape). All key elements centered and large enough to read on mobile. NEVER output a square or portrait — only 4:3 landscape.';

// Swap the size block in a full A+ prompt without rebuilding everything else.
// Used when the user wrote/edited a full merged prompt for desktop and we need mobile (or vice versa).
function _wfSwapAplusSizeBlock(prompt,targetSize){
  if(typeof prompt!=='string'||!prompt)return prompt;
  if(targetSize==='mob'){
    if(prompt.indexOf(_WF_APLUS_SIZE_DESK_FULL)>=0)return prompt.replace(_WF_APLUS_SIZE_DESK_FULL,_WF_APLUS_SIZE_MOB_FULL);
    if(prompt.indexOf(_WF_APLUS_SIZE_DESK_IMPORTED)>=0)return prompt.replace(_WF_APLUS_SIZE_DESK_IMPORTED,_WF_APLUS_SIZE_MOB_IMPORTED);
    // Fallback regex: replace the whole size block up to " TEXT RENDERING RULES:" with the mobile block
    return prompt.replace(/🔒 OUTPUT SIZE — HARD REQUIREMENT 🔒[\s\S]*?(?= TEXT RENDERING RULES:)/, _WF_APLUS_SIZE_MOB_FULL);
  }else{
    if(prompt.indexOf(_WF_APLUS_SIZE_MOB_FULL)>=0)return prompt.replace(_WF_APLUS_SIZE_MOB_FULL,_WF_APLUS_SIZE_DESK_FULL);
    if(prompt.indexOf(_WF_APLUS_SIZE_MOB_IMPORTED)>=0)return prompt.replace(_WF_APLUS_SIZE_MOB_IMPORTED,_WF_APLUS_SIZE_DESK_IMPORTED);
    return prompt.replace(/🔒 OUTPUT SIZE — HARD REQUIREMENT 🔒[\s\S]*?(?= TEXT RENDERING RULES:)/, _WF_APLUS_SIZE_DESK_FULL);
  }
}

function _wfAplusPrompt(idx,size){
  // Per-size textareas: wfAplusBasePrompt_<idx> = DESKTOP, wfAplusBasePromptMob_<idx> = MOBILE.
  // Each textarea is the exact prompt sent to the image API for that size.
  var sizeEl=document.getElementById(size==='mob'?('wfAplusBasePromptMob_'+idx):('wfAplusBasePrompt_'+idx));
  var override=sizeEl?sizeEl.value.trim():'';
  // If the size-specific textarea has a FULL merged prompt → return as-is.
  if(override && override.indexOf(_WF_APLUS_FULL_MARKER)>=0){
    return override;
  }
  // Fallback: if the OTHER size's textarea has a full prompt, derive this size via size-block swap.
  var otherEl=document.getElementById(size==='mob'?('wfAplusBasePrompt_'+idx):('wfAplusBasePromptMob_'+idx));
  var otherVal=otherEl?otherEl.value.trim():'';
  if(otherVal && otherVal.indexOf(_WF_APLUS_FULL_MARKER)>=0){
    return _wfSwapAplusSizeBlock(otherVal,size);
  }
  // Otherwise compute fresh, treating any non-marker textarea content as a small base hint
  // (legacy behavior — previous versions used the desktop textarea as a "base hint" only).
  var baseHint=override || (size==='mob' && document.getElementById('wfAplusBasePrompt_'+idx)?document.getElementById('wfAplusBasePrompt_'+idx).value.trim():'') || '';
  // Strip the marker check from base hint (it should never have marker here since we already checked above)
  return _wfComputeAplusPromptFresh(idx,size,baseHint);
}

function _wfComputeAplusPromptFresh(idx,size,aplusBaseOverride){
  var b4Key=WF_APLUS_B4_MAP[idx].key;
  var promptEl=b4Key?document.getElementById('wfPrompt_'+b4Key):null;
  // If user filled the dedicated A+ base textarea in B4, use it as the base
  // (replaces the B4-listing-derived scene). Slot overrides (Pain single-frame,
  // Solution/Paradise title-only) and FBA narrative wrapping still apply on top.
  var base=(aplusBaseOverride||'')||(promptEl?promptEl.value.trim():'');
  var isFBA=_wfProductType==='fba';
  var imported=_wfAplusImports[idx]||'';

  // If user imported a script for this slot, use it verbatim as the GROUND TRUTH — bypass B4 + narrative.
  if(imported){
    var groundTruth='USER-PROVIDED A+ SCRIPT FOR THIS IMAGE — render this EXACTLY as described. Do NOT add elements not in this script, do NOT remove elements that are in this script. This script is the GROUND TRUTH:\n\n'+imported;
    var sizeStr2=size==='desk'
      ?'🔒 OUTPUT SIZE — HARD REQUIREMENT 🔒\nDESKTOP ultra-wide banner. EXACT resolution: 1464 × 600 pixels (width × height). Aspect ratio: 2.44 : 1 (landscape, ≈21:9). Width MUST be ~2.44× height. Compose ALL content horizontally across the full width. NEVER output a square (1:1), NEVER output portrait (vertical), NEVER output 16:9 — only 2.44:1 landscape. If your default would be 1:1 or 16:9, OVERRIDE that default for this image.'
      :'🔒 OUTPUT SIZE — HARD REQUIREMENT 🔒\nMOBILE image. EXACT resolution: 600 × 450 pixels (width × height). Aspect ratio: 4 : 3 (landscape). All key elements centered and large enough to read on mobile. NEVER output a square or portrait — only 4:3 landscape.';
    var textRules2='TEXT RENDERING RULES: Every word must be spelled PERFECTLY with zero typos. ALL text on the image MUST BE IN ENGLISH ONLY — translate any Vietnamese text in the script to English while keeping the meaning. Use SHORT text only. Font family = Montserrat (or a near-identical geometric humanist sans-serif), heavy weight 700-900, sharp clean corners — NOT a rounded/soft sans-serif. Place text on solid color backgrounds or high-contrast areas only. AMAZON CLAIM-RESTRICTION: do NOT render any of these on the image: "Guaranteed", "Number 1 / #1 / Best", "Fast shipping / Free shipping", "Sale / % Off", "Cure / Heals / FDA approved", "Always / Never fails / 100%", "đảm bảo / chắc chắn / số 1 / ship nhanh / khẳng định / tốt nhất" (or any English equivalent of these). Use descriptive language ("Crafted with care", "Premium materials", "Soft cotton") instead of absolute claims.';
    var gradientRule2=_wfHeadlineColorRule({isAplus:true, isFBA:isFBA, aplusIdx:idx});
    var refImageType2=idx===0?'pain':(b4Key||'detail');
    return _wfRefPrefix(refImageType2,{skipNoRefWarning:true})+groundTruth+'\n\nAMAZON A+ CONTENT IMAGE — '+sizeStr2+' '+textRules2+' Premium quality, high contrast.\n'+gradientRule2;
  }

  // Both FBA and POD now use B4 script as the concrete scene.
  // FBA additionally wraps it with the pain/solution/paradise narrative framing.
  // SPECIAL CASE: A+ slot 0 = "Pain" image. The B4 ba prompt describes a Before/After SPLIT frame
  // which is correct for B5 listing but WRONG for A+ Pain (which must be a single PAIN-ONLY frame,
  // B&W, no product, no after-half). For A+ Pain we OVERRIDE base with a pain-only directive
  // regardless of POD/FBA — the B4 split-frame description is dropped to prevent the AI from
  // rendering an unwanted Before/After collage in this slot.
  if(idx===0){
    base='🔒 A+ PAIN IMAGE — SINGLE FRAME ONLY 🔒\n'
      +'This image is ONE single PAIN scene — NOT a Before/After collage, NOT a split frame, NOT a transformation story.\n'
      +'• THE PERSON IN THIS IMAGE = PERSON A (the referenced B2 protagonist, same face as the attached reference photo). Use Person A\'s face — DO NOT generate a different face, DO NOT use Person B (giver/beneficiary) here. Person A appears alone in this pain scene.\n'
      +'• Person A is in a real everyday setting where the product would normally help — but the product is absent.\n'
      +'• EMOTION TONE: MILD / LOW-ENERGY only. Person A looks BORED / UNINTERESTED / MILDLY DISSATISFIED / LACKING SOMETHING SPECIAL — like a normal slightly-dull moment, NOT a crisis. Subtle expression: faint frown, blank stare at the wall/window, casual chin-rest, fingers tapping, slight sigh — nothing dramatic. ABSOLUTELY NOT: crying, tears, anguished face, head-in-hands grief, sobbing posture, hospital/funeral imagery, anything suggesting bereavement or major life crisis. The pain is "this everyday moment feels flat / nothing makes it special" — gentle longing, not catastrophic.\n'
      +'• NO product in the frame anywhere. NO "After" version of the same person. NO solution shown. NO transformation arrow.\n'
      +'• Whole frame is desaturated / B&W / cold-toned end-to-end (NOT just one half). Dim lighting, subtle vignette, low saturation.\n'
      +'• ONE pain-statement headline (Montserrat bold, large, high-contrast). Optionally ONE soft empathy sub-line. NO "Before" / "After" labels anywhere.\n'
      +'• Ignore any Before/After split layout the B4 script may suggest — for THIS A+ Pain slot only the BEFORE half exists, rendered full-frame, with Person A.';
  }
  // A+ Slot 2 (idx=1, "Solution + Functions") and Slot 3 (idx=2, "Paradise") — TITLE-ONLY rule.
  // The IMAGE renders headline title + product/person scene. NO icon callouts, NO labels, NO sub-text.
  if(idx===1||idx===2){
    var slotLabel=idx===1?'IMAGE 2 — SOLUTION':'IMAGE 3 — PARADISE';
    base=(base?base+'\n\n':'')+
      '🔒🔒🔒 '+slotLabel+' — ABSOLUTE TITLE-ONLY 🔒🔒🔒\n'
      +'THIS IMAGE HAS EXACTLY ONE PIECE OF TEXT: the headline title at the top. Nothing else.\n'
      +'\n'
      +'BANNED — DO NOT render any of the following on the image (this is non-negotiable):\n'
      +'• ❌ Sub-line / sub-text / tagline under the headline\n'
      +'• ❌ Icon callouts with text labels (NO "Your Photo" / "Family Name" / "Entryway Decor" / "Daily Storage" / "Pine Wood" / "Iron Hooks" / "5x11 Size" or ANY label-with-icon)\n'
      +'• ❌ Pill badges with text inside\n'
      +'• ❌ Connector lines from icons to product parts WITH text labels at the icon end\n'
      +'• ❌ Bullet lists rendered on image\n'
      +'• ❌ Numbered captions / step numbers\n'
      +'• ❌ "Features at a glance" / "What you get" / "Includes" text boxes\n'
      +'• ❌ Any small-print text in corners / edges / footer of the image\n'
      +'• ❌ Watermark text\n'
      +'• ❌ Brand name / product name in a separate label\n'
      +'\n'
      +'ALLOWED — only this:\n'
      +'• ✅ ONE headline at top — Montserrat bold, large, high-contrast, single line preferred (≤6 words)\n'
      +'• ✅ The product naturally placed in scene (held / worn / displayed by person)\n'
      +'• ✅ Person + scene + lighting (visual storytelling only)\n'
      +'• ✅ ZERO icons OR at most 1 small purely-decorative icon (no text near it)\n'
      +'\n'
      +'If the B4 SCRIPT or FBA narrative below mentions "3 function callouts" / "icon + label" / "benefit labels with icons" / "feature highlights" / "Confidence, Freedom, Pride, Satisfaction" or similar text-with-icon callouts — IGNORE those. Render visual storytelling instead. ONE headline is the ONLY text element.\n'
      +'\n'
      +'Visual style of the headline: same Montserrat geometric flat 2D look as other images in the set. Color from the locked palette. NO 3D bevel.';
  }
  if(isFBA){
    var narrative=WF_APLUS_FBA_NARRATIVE[idx]||'';
    if(base && narrative && idx!==0){
      base='B4 SCRIPT — concrete scene to draw for this A+ image (use as the visual foundation):\n'
        +base
        +'\n\nA+ NARRATIVE FRAMING — apply ON TOP of the B4 scene (do NOT replace it; enrich it with this emotional/structural role):\n'
        +narrative;
    }else if(idx===0 && narrative){
      // A+ Pain: stack the FBA pain narrative AFTER the pain-only override (both reinforce single-frame)
      base=base+'\n\n'+narrative;
    }else if(narrative && !base){
      base=narrative;
    }else if(!base){
      base='Create a premium Amazon A+ Content image for: '+WF_APLUS_B4_MAP[idx].name;
    }
  }else if(!base){
    // POD slot 5 (warranty/care) has no B4 base — fall back to a generic care/warranty prompt
    if(idx===5){
      base='Create a premium Amazon A+ Content image showing easy product CARE / MAINTENANCE steps and a WARRANTY badge for trust. '
        +'Layout: 3-4 care icons (cloth, water-drop, no-bleach, sun) with short labels + a prominent warranty shield. '
        +'Bright clean background, single trust-color accent. Headline: "Built to Last — Easy to Care For". '
        +'Sub-text: short reassurance. ALL TEXT IN ENGLISH ONLY.';
    }else{
      base='Create a premium Amazon A+ Content image for: '+WF_APLUS_B4_MAP[idx].name;
    }
  }

  var sizeStr=size==='desk'
    ?'🔒 OUTPUT SIZE — HARD REQUIREMENT 🔒\nDESKTOP ultra-wide banner. EXACT resolution: 1464 × 600 pixels (width × height). Aspect ratio: 2.44 : 1 (landscape, ≈21:9). Width MUST be ~2.44× height. This is an extremely wide panoramic image — compose ALL content horizontally across the full width. Text and graphics must be spread wide, NOT stacked vertically. NEVER output a square (1:1), NEVER output portrait (vertical), NEVER output 16:9 — only 2.44:1 landscape. If your default would be 1:1 or 16:9, OVERRIDE that default for this image.'
    :'🔒 OUTPUT SIZE — HARD REQUIREMENT 🔒\nMOBILE image. EXACT resolution: 600 × 450 pixels (width × height). Aspect ratio: 4 : 3 (landscape). Compact vertical-friendly composition for phone screens. All key elements centered and large enough to read on mobile. NEVER output a square or portrait — only 4:3 landscape.';
  var textRules='TEXT RENDERING RULES: Every word must be spelled PERFECTLY with zero typos. ALL text on the image MUST BE IN ENGLISH ONLY — no Vietnamese, no other languages. Use SIMPLE, SHORT words (max 3-4 words per line). Font family = Montserrat (or a near-identical geometric humanist sans-serif), heavy weight 700-900, sharp clean corners — NOT a rounded/soft sans-serif, NOT Comic Sans, NOT a script display. Keep text to MINIMUM — prefer icons and visuals over text. If text is needed, use only: product name, 2-3 word feature labels, step numbers. NEVER use long sentences or paragraphs as text overlay. Place text on solid color backgrounds or high-contrast areas only. AMAZON CLAIM-RESTRICTION: do NOT render any of these on the image: "Guaranteed", "Number 1 / #1 / Best", "Fast shipping / Free shipping", "Sale / % Off", "Cure / Heals / FDA approved", "Always / Never fails / 100%", "đảm bảo / chắc chắn / số 1 / ship nhanh / khẳng định / tốt nhất" (or any English equivalent). Use descriptive language ("Crafted with care", "Premium materials", "Soft cotton") instead of absolute claims.';
  // Headline color rule: B&W for FBA A+ pain frame (idx 0), gradient otherwise
  var gradientRule=_wfHeadlineColorRule({isAplus:true, isFBA:isFBA, aplusIdx:idx});
  // For A+ Pain (idx=0): use a neutral image-type for refPrefix (so the BA split-frame layout
  // override from `case 'ba'` doesn't fight against the single-frame pain-only directive),
  // AND drop the "Person USING/HOLDING the product" suffix because pain has NO product.
  var refImageType=idx===0?'pain':b4Key;
  var personSuffix=idx===0
    ?' Person is alone in the painful scene — NO product anywhere in this image.'
    :' Person USING/HOLDING the product — product is being used by the person naturally, no standalone product alongside.';
  return _wfRefPrefix(refImageType,{skipNoRefWarning:true})+base+'\n\nAMAZON A+ CONTENT IMAGE — '+sizeStr+' '+textRules+' Premium quality, high contrast.'+personSuffix+'\n'+gradientRule;
}

// Fit image into exact dimensions without stretch or crop
// Uses "contain" logic: scales to fit, fills remaining space with sampled edge color
function _wfResizeExact(dataUrl,targetW,targetH,callback){
  var img=new Image();
  img.onload=function(){
    var canvas=document.createElement('canvas');
    canvas.width=targetW;canvas.height=targetH;
    var ctx=canvas.getContext('2d');
    // Sample edge color from source image for natural fill
    var tmpCanvas=document.createElement('canvas');
    tmpCanvas.width=img.width;tmpCanvas.height=img.height;
    var tmpCtx=tmpCanvas.getContext('2d');
    tmpCtx.drawImage(img,0,0);
    // Sample from center-left and center-right edges
    var edgeData=tmpCtx.getImageData(2,Math.floor(img.height/2),1,1).data;
    ctx.fillStyle='rgb('+edgeData[0]+','+edgeData[1]+','+edgeData[2]+')';
    ctx.fillRect(0,0,targetW,targetH);
    // Fit image (contain)
    var scale=Math.min(targetW/img.width,targetH/img.height);
    var drawW=Math.round(img.width*scale);
    var drawH=Math.round(img.height*scale);
    var offsetX=Math.round((targetW-drawW)/2);
    var offsetY=Math.round((targetH-drawH)/2);
    ctx.drawImage(img,offsetX,offsetY,drawW,drawH);
    callback(canvas.toDataURL('image/png'));
  };
  img.onerror=function(){callback(dataUrl)};
  img.src=dataUrl;
}

function wfGenAplusSingle(idx){
  var deskEl=document.getElementById('wfAplus_'+idx+'_desk');
  var mobEl=document.getElementById('wfAplus_'+idx+'_mob');
  var cfg=getImageConfig();
  var skipMob=!!cfg.aplusDeskOnly;
  deskEl.innerHTML='<div style="color:#fbbf24;font-size:9px">Generating desktop...</div>';
  if(skipMob){mobEl.innerHTML='<div style="color:#64748b;font-size:9px;padding:4px">Mobile skipped (Desktop Only)</div>';}
  else{mobEl.innerHTML='<div style="color:#fbbf24;font-size:9px">Generating mobile...</div>';}
  // Desktop 1464x600 — keep aspectRatio:auto, prompt enforces exact resolution
  _wfCallAplusImageAPI(_wfAplusPrompt(idx,'desk'),'auto',function(err,dataUrl){
    if(err){deskEl.innerHTML='<div style="color:#fca5a5;font-size:8px;padding:4px">'+err+'</div>';return}
    deskEl.innerHTML='<img src="'+dataUrl+'" style="width:100%;height:100%;object-fit:contain;border-radius:3px">';
    _wfAplusImages.desk[idx]=dataUrl;
  });
  if(!skipMob){
    // Mobile 600x450 — keep 4:3 ratio
    _wfCallAplusImageAPI(_wfAplusPrompt(idx,'mob'),'4:3',function(err,dataUrl){
      if(err){mobEl.innerHTML='<div style="color:#fca5a5;font-size:8px;padding:4px">'+err+'</div>';return}
      mobEl.innerHTML='<img src="'+dataUrl+'" style="width:100%;height:100%;object-fit:contain;border-radius:3px">';
      _wfAplusImages.mob[idx]=dataUrl;
    });
  }
}

// Generate only ONE size (desktop OR mobile) of a single A+ card
function wfGenAplusSize(idx, size){
  if(size!=='desk'&&size!=='mob')return;
  var slot=document.getElementById('wfAplus_'+idx+'_'+size);
  if(!slot)return;
  var ratio=size==='desk'?'auto':'4:3';
  slot.innerHTML='<div style="color:#fbbf24;font-size:9px">Generating '+(size==='desk'?'desktop':'mobile')+'...</div>';
  _wfCallAplusImageAPI(_wfAplusPrompt(idx,size),ratio,function(err,dataUrl){
    if(err){slot.innerHTML='<div style="color:#fca5a5;font-size:8px;padding:4px">'+err+'</div>';return}
    slot.innerHTML='<img src="'+dataUrl+'" style="width:100%;height:100%;object-fit:contain;border-radius:3px">';
    _wfAplusImages[size==='desk'?'desk':'mob'][idx]=dataUrl;
  });
}

// Inject per-size "Gen" mini-buttons inside each A+ card's desktop/mobile label
(function injectAplusSizeButtons(){
  function init(){
    for(var i=0;i<WF_APLUS_B4_MAP.length;i++){
      ['desk','mob'].forEach(function(size){
        var slot=document.getElementById('wfAplus_'+i+'_'+size);
        if(!slot)return;
        var wrapper=slot.parentNode;
        if(!wrapper||wrapper.querySelector('.wf-aplus-size-btn'))return;
        var labelDiv=wrapper.querySelector('div');
        if(!labelDiv)return;
        var btn=document.createElement('button');
        btn.className='wf-aplus-size-btn';
        btn.textContent='Gen';
        btn.title='Generate only this '+(size==='desk'?'desktop (1464×600)':'mobile (600×450)')+' image';
        btn.style.cssText='background:#fbbf2420;color:#fbbf24;border:1px solid #fbbf2460;padding:1px 7px;border-radius:3px;font-size:8px;font-weight:600;cursor:pointer;margin-left:6px;vertical-align:0px;line-height:1.2';
        btn.onclick=(function(idx,sz){return function(ev){ev.stopPropagation();wfGenAplusSize(idx,sz)}})(i,size);
        labelDiv.appendChild(btn);
      });
    }
  }
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',init);
  else setTimeout(init,300);
  // Re-inject if the tab is opened later (DOM might be hidden initially)
  document.addEventListener('click',function(e){
    var t=e.target&&e.target.closest&&e.target.closest('[data-t="images"]');
    if(t)setTimeout(init,200);
  });
})();

function wfGenerateAllAplus(){
  var status=document.getElementById('wfAplusGenStatus');
  var cfg=getImageConfig();
  var skipMob=!!cfg.aplusDeskOnly;
  var n=_wfAplusCount();
  var total=skipMob?n:n*2,done=0;
  var label=skipMob?(n+' desktop (mobile skipped)'):(n+' desktop + '+n+' mobile');
  status.innerHTML='<span style="color:#fbbf24">Generating 0/'+total+' ('+label+')...</span>';
  for(var i=0;i<n;i++){
    (function(idx){
      var deskEl=document.getElementById('wfAplus_'+idx+'_desk');
      var mobEl=document.getElementById('wfAplus_'+idx+'_mob');
      deskEl.innerHTML='<div style="color:#fbbf24;font-size:9px">Generating...</div>';
      if(skipMob){mobEl.innerHTML='<div style="color:#64748b;font-size:9px;padding:4px">Mobile skipped</div>';}
      else{mobEl.innerHTML='<div style="color:#fbbf24;font-size:9px">Generating...</div>';}
      _wfCallAplusImageAPI(_wfAplusPrompt(idx,'desk'),'auto',function(err,dataUrl){
        done++;
        status.innerHTML='<span style="color:#fbbf24">'+done+'/'+total+'...</span>';
        if(err){deskEl.innerHTML='<div style="color:#fca5a5;font-size:8px;padding:4px">'+err+'</div>';}
        else{deskEl.innerHTML='<img src="'+dataUrl+'" style="width:100%;height:100%;object-fit:contain;border-radius:3px">';_wfAplusImages.desk[idx]=dataUrl;}
        if(done>=total)status.innerHTML='<span style="color:#6ee7b7">All '+total+' A+ images done!</span>';
      });
      if(!skipMob){
        _wfCallAplusImageAPI(_wfAplusPrompt(idx,'mob'),'4:3',function(err,dataUrl){
          done++;
          status.innerHTML='<span style="color:#fbbf24">'+done+'/'+total+'...</span>';
          if(err){mobEl.innerHTML='<div style="color:#fca5a5;font-size:8px;padding:4px">'+err+'</div>';}
          else{mobEl.innerHTML='<img src="'+dataUrl+'" style="width:100%;height:100%;object-fit:contain;border-radius:3px">';_wfAplusImages.mob[idx]=dataUrl;}
          if(done>=total)status.innerHTML='<span style="color:#6ee7b7">All '+total+' A+ images done!</span>';
        });
      }
    })(i);
  }
}

function wfDownloadAplusSingle(idx,size){
  var img=size==='mob'?_wfAplusImages.mob[idx]:_wfAplusImages.desk[idx];
  if(!img)return;
  var a=document.createElement('a');a.href=img;
  a.download='aplus_'+(idx+1)+'_'+WF_APLUS_B4_MAP[idx].name.replace(/\s+/g,'_').toLowerCase()+'_'+size+'.png';
  a.click();
}

function wfToggleAplusEdit(idx){
  var el=document.getElementById('wfAplusEdit_'+idx);
  if(!el)return;
  // Toggle between none and grid
  var willOpen=el.style.display!=='grid';
  el.style.display=willOpen?'grid':'none';
  if(willOpen){
    // Lazily inject a "Full computed prompt" preview block at the top of the edit panel.
    // Spans both grid columns. Read-only — to change the base prompt, edit the A+ textarea in B4.
    var previewId='wfAplusFullPreview_'+idx;
    var preview=document.getElementById(previewId);
    if(!preview){
      preview=document.createElement('div');
      preview.id=previewId;
      preview.style.cssText='grid-column:1/-1;margin-bottom:6px;padding:8px;background:#020617;border:1px solid #475569;border-radius:4px';
      preview.innerHTML='<div style="display:flex;align-items:center;gap:6px;margin-bottom:4px;flex-wrap:wrap">'
        +'<span style="font-size:8px;font-weight:700;color:#fbbf24;text-transform:uppercase;letter-spacing:.4px">Full A+ Prompt (computed)</span>'
        +'<div style="display:flex;gap:3px;margin-left:auto">'
        +'<button type="button" data-aplus-preview-size="desk" data-aplus-idx="'+idx+'" style="background:#1e293b;color:#fbbf24;border:1px solid #475569;padding:2px 7px;border-radius:3px;font-size:9px;cursor:pointer;font-weight:600">Desktop</button>'
        +'<button type="button" data-aplus-preview-size="mob" data-aplus-idx="'+idx+'" style="background:#1e293b;color:#94a3b8;border:1px solid #475569;padding:2px 7px;border-radius:3px;font-size:9px;cursor:pointer">Mobile</button>'
        +'<button type="button" data-aplus-preview-copy="'+idx+'" style="background:#1e293b;color:#6ee7b7;border:1px solid #475569;padding:2px 7px;border-radius:3px;font-size:9px;cursor:pointer">Copy</button>'
        +'</div>'
        +'</div>'
        +'<textarea readonly id="wfAplusFullPromptTA_'+idx+'" rows="6" style="width:100%;background:#0f172a;border:1px solid #334155;color:#cbd5e1;padding:6px 8px;border-radius:3px;font-size:9px;resize:vertical;font-family:Consolas,\'Fira Code\',monospace;line-height:1.45"></textarea>'
        +'<div style="font-size:8px;color:#64748b;margin-top:3px">Read-only preview. To change base scene → edit "A+ Content Prompts" in B4. ADDITIONAL EDITS below are appended at re-gen time.</div>';
      // Insert at very top of the edit panel
      el.insertBefore(preview,el.firstChild);
      // Wire button handlers
      var btns=preview.querySelectorAll('button[data-aplus-preview-size]');
      btns.forEach(function(b){
        b.addEventListener('click',function(){
          var size=b.getAttribute('data-aplus-preview-size');
          var i=parseInt(b.getAttribute('data-aplus-idx'),10);
          _wfRefreshAplusFullPreview(i,size);
          // Highlight active button
          var siblings=preview.querySelectorAll('button[data-aplus-preview-size]');
          siblings.forEach(function(s){
            var active=s.getAttribute('data-aplus-preview-size')===size;
            s.style.color=active?'#fbbf24':'#94a3b8';
            s.style.fontWeight=active?'600':'normal';
          });
        });
      });
      var copyBtn=preview.querySelector('button[data-aplus-preview-copy]');
      if(copyBtn){
        copyBtn.addEventListener('click',function(){
          var ta=document.getElementById('wfAplusFullPromptTA_'+idx);
          if(!ta)return;
          ta.select();
          try{navigator.clipboard.writeText(ta.value)}catch(e){document.execCommand('copy')}
          var orig=copyBtn.textContent;copyBtn.textContent='Copied!';
          setTimeout(function(){copyBtn.textContent=orig},1200);
        });
      }
    }
    // Always refresh content on each open (in case B4 base changed)
    _wfRefreshAplusFullPreview(idx,'desk');
  }
}

function _wfRefreshAplusFullPreview(idx,size){
  var ta=document.getElementById('wfAplusFullPromptTA_'+idx);
  if(!ta)return;
  try{ta.value=_wfAplusPrompt(idx,size||'desk');}
  catch(e){ta.value='[Error building prompt: '+(e&&e.message||e)+']';}
}

function wfEditAplusSingle(idx,size,optEditText,optCallback){
  var editPrompt=(typeof optEditText==='string'&&optEditText)
    ? optEditText.trim()
    : (function(){var el=document.getElementById('wfAplusEditPrompt_'+idx+'_'+size);return el?el.value.trim():''})();
  var done=function(err){if(typeof optCallback==='function')optCallback(err)};
  if(!editPrompt){done('No edit prompt');return}
  var elId='wfAplus_'+idx+'_'+size;
  var container=document.getElementById(elId);
  if(!container){done('Slot not found');return}
  container.innerHTML='<div style="color:#fbbf24;font-size:9px">Re-generating...</div>';
  var ratio=size==='desk'?'auto':'4:3';
  var prompt=_wfAplusPrompt(idx,size)+'\n\nADDITIONAL EDITS: '+editPrompt;
  // Use previous generated image as reference for consistency
  var oldImg=size==='desk'?_wfAplusImages.desk[idx]:_wfAplusImages.mob[idx];
  // Temporarily add old image to refs
  var origProduct=_wfProductDataUrl;
  // Build custom refs: old image + product + person
  var customRefs=[];
  if(oldImg)customRefs.push(oldImg);
  if(_wfProductDataUrl)customRefs.push(_wfProductDataUrl);
  if(_wfPersonADataUrl)customRefs.push(_wfPersonADataUrl);
  if(_wfPersonBDataUrl)customRefs.push(_wfPersonBDataUrl);
  if(oldImg)prompt='I am providing the PREVIOUS version of this image as the FIRST reference. Keep the same overall composition, layout, and style — only apply the edits I describe.\n\n'+prompt;
  // Call API with custom refs instead of default
  var cfg=getImageConfig();
  var model=cfg.modelImageGen||'gemini-3.1-flash-image-preview';
  if(model.startsWith('seedream')){
    _seedreamCall({
      model:model,
      prompt:prompt,
      refs:customRefs||[],
      size:_seedreamSize(ratio||'auto','2K'),
      watermark:false,
      n:1,
      arkKey:cfg.arkKey
    },function(err,dataUrl){
      if(err){container.innerHTML='<div style="color:#fca5a5;font-size:8px;padding:4px">'+err+'</div>';done(err);return}
      container.innerHTML='<img src="'+dataUrl+'" style="width:100%;height:100%;object-fit:contain;border-radius:3px">';
      if(size==='desk')_wfAplusImages.desk[idx]=dataUrl;
      else _wfAplusImages.mob[idx]=dataUrl;
      done(null);
    });
    return;
  }
  if(model.startsWith('gemini')){
    if(!cfg.geminiKey){container.innerHTML='<div style="color:#fca5a5;font-size:8px">Gemini key not set</div>';done('Gemini key not set');return}
    var imgCfg={imageSize:'2K'};
    if(ratio!=='auto')imgCfg.aspectRatio=ratio;
    var genConfig={responseModalities:['IMAGE'],imageConfig:imgCfg};
    var contentParts=[{text:prompt}];
    customRefs.forEach(function(dataUrl){
      if(!dataUrl||typeof dataUrl!=='string')return;
      var match=dataUrl.match(/^data:([^;]+);base64,(.+)$/);
      if(match)contentParts.push({inlineData:{mimeType:match[1],data:match[2]}});
    });
    var reqBody;
    try{reqBody=JSON.stringify({contents:[{parts:contentParts}],generationConfig:genConfig})}
    catch(e){container.innerHTML='<div style="color:#fca5a5;font-size:8px">Image data too large</div>';done('Image data too large');return}
    fetch('https://generativelanguage.googleapis.com/v1beta/models/'+model+':generateContent?key='+cfg.geminiKey,{
      method:'POST',headers:{'Content-Type':'application/json'},body:reqBody
    }).then(function(r){return r.json()}).then(function(d){
      if(d.candidates&&d.candidates[0]){
        var parts=d.candidates[0].content.parts;
        for(var i=0;i<parts.length;i++){
          if(parts[i].inlineData){
            var dataUrl='data:'+parts[i].inlineData.mimeType+';base64,'+parts[i].inlineData.data;
            container.innerHTML='<img src="'+dataUrl+'" style="width:100%;height:100%;object-fit:contain;border-radius:3px">';
            if(size==='desk')_wfAplusImages.desk[idx]=dataUrl;
            else _wfAplusImages.mob[idx]=dataUrl;
            done(null);return;
          }
        }
        container.innerHTML='<div style="color:#fca5a5;font-size:8px">No image in response</div>';done('No image in response');
      }else{var em=d.error&&d.error.message||'API error';container.innerHTML='<div style="color:#fca5a5;font-size:8px">'+em+'</div>';done(em)}
    }).catch(function(e){var em=e&&e.message||'Error';container.innerHTML='<div style="color:#fca5a5;font-size:8px">'+em+'</div>';done(em)});
  }else{
    // Fallback: use standard API call without old image ref
    _wfCallAplusImageAPI(prompt,ratio,function(err,dataUrl){
      if(err){container.innerHTML='<div style="color:#fca5a5;font-size:8px;padding:4px">'+err+'</div>';done(err);return}
      container.innerHTML='<img src="'+dataUrl+'" style="width:100%;height:100%;object-fit:contain;border-radius:3px">';
      if(size==='desk')_wfAplusImages.desk[idx]=dataUrl;
      else _wfAplusImages.mob[idx]=dataUrl;
      done(null);
    });
  }
}

// ═══════════════════════════════════════════════════════════════
// RESET + PERSISTENT GALLERY (server-side disk storage)
// ═══════════════════════════════════════════════════════════════

function wfResetWorkflow(){
  if(!confirm('Reset workflow? This clears all inputs and images.\n\n(Use "Save to Gallery" first if you want to keep this run.)'))return;
  _wfClearWorkflowState();
}

function wfSaveRun(){
  var hasImages=Object.keys(_wfGeneratedImages||{}).length
    ||(_wfAplusImages&&(_wfAplusImages.desk||[]).filter(Boolean).length+(_wfAplusImages.mob||[]).filter(Boolean).length);
  if(!hasImages){alert('Nothing to save — generate some images first.');return}
  _wfSaveCurrentRun(function(d){
    if(d&&d.ok)alert('Run saved to Gallery.');
    else alert('Save failed: '+((d&&d.error)||'unknown error'));
  });
}

function _wfGetCurrentProductTitle(){
  // Try: B1 competitor title line, then first line of competitor info
  var comp=document.getElementById('wfCompetitorInfo');
  if(comp&&comp.value){
    var m=comp.value.match(/PRODUCT TITLE:\s*([^\n]+)/i)||comp.value.match(/^([^\n]{10,120})/);
    if(m)return m[1].trim().substring(0,120);
  }
  return 'Untitled product '+new Date().toISOString().slice(0,16).replace('T',' ');
}

function _wfSaveCurrentRun(callback){
  var runId='run_'+Date.now();
  var payload={
    runId:runId,
    timestamp:new Date().toISOString(),
    productTitle:_wfGetCurrentProductTitle(),
    productType:_wfProductType||'pod',
    images:{
      listing:_wfGeneratedImages||{},
      aplus_desk:(_wfAplusImages&&_wfAplusImages.desk)||[],
      aplus_mob:(_wfAplusImages&&_wfAplusImages.mob)||[]
    }
  };
  var status=document.getElementById('wfGalleryRunsStatus');
  if(status)status.textContent='Saving run...';
  fetch(B+'/api/gallery/save',{
    method:'POST',headers:{'Content-Type':'application/json'},
    body:JSON.stringify(payload)
  }).then(function(r){return r.json()}).then(function(d){
    if(status)status.textContent=d.ok?'Saved!':'Save failed: '+(d.error||'');
    if(typeof callback==='function')callback(d);
  }).catch(function(e){
    if(status)status.textContent='Save error: '+(e.message||e);
    if(typeof callback==='function')callback({ok:false,error:e.message});
  });
}

function _wfClearWorkflowState(){
  // Clear global state
  _wfPersonADataUrl=null;
  _wfPersonBDataUrl=null;
  _wfProductDataUrl=null;
  _wfCompetitorMainImage=null;
  _wfGeneratedImages={};
  _wfAplusImages={desk:[],mob:[]};
  _wfAplusImports=[null,null,null,null,null,null];
  _wfAutoPalette=null;
  var aplusImportTa=document.getElementById('wfAplusImportText');if(aplusImportTa)aplusImportTa.value='';
  var aplusImportSt=document.getElementById('wfAplusImportStatus');if(aplusImportSt)aplusImportSt.innerHTML='';
  try{_wfRefreshAplusImportBadges()}catch(e){}
  // Clear textareas
  var textIds=['wfScrapeUrl','wfCompetitorInfo','wfMyProductInfo','wfPersonPrompt','wfPersonPromptA','wfPersonPromptB','wfProductPrompt','wfScriptInput'];
  textIds.forEach(function(id){var el=document.getElementById(id);if(el)el.value=''});
  // Clear output sections (wfOut_*)
  ['wfOut_audience','wfOut_main','wfOut_usp','wfOut_ba','wfOut_comp','wfOut_feat','wfOut_detail','wfOut_guide','wfOut_functions','wfOut_heaven_hell','wfOut_style','wfOut_details'].forEach(function(id){var el=document.getElementById(id);if(el)el.value=''});
  // Clear B4 prompts + edit prompts
  ['usp','ba','comp','feat','detail','guide'].forEach(function(key){
    var p=document.getElementById('wfPrompt_'+key);if(p)p.value='';
    var e=document.getElementById('wfEditPrompt_'+key);if(e)e.value='';
    var img=document.getElementById('wfImg_'+key);
    if(img)img.innerHTML='<svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="#334155" stroke-width="1.5"><rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="1.5"/><polyline points="21 15 16 10 5 21"/></svg>';
  });
  // Clear A+ edit prompts + containers
  for(var i=0;i<WF_APLUS_B4_MAP.length;i++){
    ['desk','mob'].forEach(function(s){
      var ep=document.getElementById('wfAplusEditPrompt_'+i+'_'+s);if(ep)ep.value='';
      var c=document.getElementById('wfAplus_'+i+'_'+s);
      if(c)c.innerHTML='<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#334155" stroke-width="1.5"><rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="1.5"/><polyline points="21 15 16 10 5 21"/></svg>';
    });
  }
  // Clear B2 + B3 previews
  ['wfPersonPreview','wfPersonPreviewA','wfPersonPreviewB','wfProductPreview'].forEach(function(id){
    var el=document.getElementById(id);if(!el)return;
    var img=el.querySelector('img');if(img)img.remove();
    var ph=document.getElementById(id.replace('Preview','Placeholder'));if(ph)ph.style.display='';
  });
  // Clear file upload inputs (so same filename can be re-selected after reset)
  ['wfPersonUpload','wfPersonUploadA','wfPersonUploadB','wfProductUpload'].forEach(function(id){
    var el=document.getElementById(id);if(el)try{el.value=''}catch(e){}
  });
  // Clear scraped images bar
  var bar=document.getElementById('wfScrapedImagesBar');if(bar)bar.style.display='none';
  // Disable competitor-gen button
  var btnComp=document.getElementById('btnWfGenFromComp');if(btnComp){btnComp.disabled=true;btnComp.style.opacity='0.5'}
  // Navigate to B1
  if(typeof wfNextStep==='function')wfNextStep('wf-s1');
  // Refresh gallery runs list
  if(typeof wfLoadGallery==='function')wfLoadGallery();
}

function wfLoadGallery(){
  var grid=document.getElementById('wfGalleryRuns');
  var status=document.getElementById('wfGalleryRunsStatus');
  if(!grid)return;
  grid.innerHTML='<div style="text-align:center;color:#475569;font-size:11px;padding:20px">Loading...</div>';
  if(status)status.textContent='';
  fetch(B+'/api/gallery/list').then(function(r){return r.json()}).then(function(d){
    if(!d.ok){grid.innerHTML='<div style="color:#fca5a5;font-size:10px;padding:12px">'+(d.error||'Failed to load')+'</div>';return}
    var runs=d.runs||[];
    if(!runs.length){grid.innerHTML='<div style="text-align:center;color:#475569;font-size:11px;padding:20px">No saved runs yet. Click Reset after generating images to save a run.</div>';return}
    if(status)status.textContent=runs.length+' run'+(runs.length>1?'s':'');
    var html=runs.map(function(r){
      var title=(r.productTitle||'Untitled').substring(0,80);
      var ts=r.timestamp?new Date(r.timestamp).toLocaleString():'';
      var typeBadge=r.productType==='fba'?'<span style="background:#f59e0b;color:#0f172a;padding:1px 6px;border-radius:3px;font-size:8px;font-weight:700;margin-right:6px">FBA</span>':'<span style="background:#a78bfa;color:#0f172a;padding:1px 6px;border-radius:3px;font-size:8px;font-weight:700;margin-right:6px">POD</span>';
      return '<div class="wf-run-card" style="background:#0f172a;border:1px solid #334155;border-radius:6px;overflow:hidden">'
        +'<div style="display:flex;align-items:center;gap:8px;padding:8px 10px;cursor:pointer" onclick="wfToggleGalleryRun(\''+r.runId+'\')">'
        +typeBadge
        +'<span style="font-size:10px;color:#e2e8f0;font-weight:600;flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap" title="'+title+'">'+title+'</span>'
        +'<span style="font-size:9px;color:#64748b">'+ts+'</span>'
        +'<button onclick="event.stopPropagation();wfDownloadGalleryRun(\''+r.runId+'\',this)" style="background:#22c55e20;color:#86efac;border:none;padding:3px 7px;border-radius:3px;font-size:9px;cursor:pointer;margin-right:4px">Download ZIP</button>'
        +'<button onclick="event.stopPropagation();wfDeleteGalleryRun(\''+r.runId+'\')" style="background:#ef444420;color:#fca5a5;border:none;padding:3px 7px;border-radius:3px;font-size:9px;cursor:pointer">Delete</button>'
        +'<svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="#64748b" stroke-width="2"><polyline points="6 9 12 15 18 9"/></svg>'
        +'</div>'
        +'<div id="wfRun_'+r.runId+'" style="display:none;padding:8px 10px;border-top:1px solid #1e293b"></div>'
        +'</div>';
    }).join('');
    grid.innerHTML=html;
  }).catch(function(e){
    grid.innerHTML='<div style="color:#fca5a5;font-size:10px;padding:12px">Load error: '+(e.message||e)+'</div>';
  });
}

function wfToggleGalleryRun(runId){
  var el=document.getElementById('wfRun_'+runId);
  if(!el)return;
  if(el.style.display==='block'){el.style.display='none';return}
  el.style.display='block';
  if(el.dataset.loaded==='1')return;
  el.innerHTML='<div style="color:#64748b;font-size:9px">Loading images...</div>';
  fetch(B+'/api/gallery/run?id='+encodeURIComponent(runId)).then(function(r){return r.json()}).then(function(d){
    if(!d.ok){el.innerHTML='<div style="color:#fca5a5;font-size:9px">'+(d.error||'Failed')+'</div>';return}
    var html='';
    // Listing images
    var listing=d.images&&d.images.listing||{};
    var listingKeys=Object.keys(listing);
    if(listingKeys.length){
      html+='<div style="font-size:9px;font-weight:700;color:#a78bfa;text-transform:uppercase;margin-bottom:4px">Listing Images ('+listingKeys.length+')</div>';
      html+='<div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(120px,1fr));gap:6px;margin-bottom:10px">';
      listingKeys.forEach(function(k){
        html+='<div style="background:#1e293b;border-radius:4px;overflow:hidden"><img src="'+listing[k]+'" style="width:100%;aspect-ratio:1;object-fit:cover" onclick="window.open(this.src)"/><div style="padding:2px 5px;font-size:8px;color:#94a3b8">'+k+'</div></div>';
      });
      html+='</div>';
    }
    // A+ images
    var desk=d.images&&d.images.aplus_desk||[];
    var mob=d.images&&d.images.aplus_mob||[];
    var deskCount=desk.filter(Boolean).length,mobCount=mob.filter(Boolean).length;
    if(deskCount||mobCount){
      html+='<div style="font-size:9px;font-weight:700;color:#fbbf24;text-transform:uppercase;margin-bottom:4px">A+ Content (Desktop: '+deskCount+', Mobile: '+mobCount+')</div>';
      html+='<div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(120px,1fr));gap:6px">';
      for(var i=0;i<Math.max(desk.length,mob.length);i++){
        if(desk[i])html+='<div style="background:#1e293b;border-radius:4px;overflow:hidden"><img src="'+desk[i]+'" style="width:100%;aspect-ratio:1464/600;object-fit:cover" onclick="window.open(this.src)"/><div style="padding:2px 5px;font-size:8px;color:#94a3b8">A+'+(i+1)+' desk</div></div>';
        if(mob[i])html+='<div style="background:#1e293b;border-radius:4px;overflow:hidden"><img src="'+mob[i]+'" style="width:100%;aspect-ratio:600/450;object-fit:cover" onclick="window.open(this.src)"/><div style="padding:2px 5px;font-size:8px;color:#94a3b8">A+'+(i+1)+' mob</div></div>';
      }
      html+='</div>';
    }
    if(!html)html='<div style="color:#64748b;font-size:9px">No images in this run</div>';
    el.innerHTML=html;
    el.dataset.loaded='1';
  }).catch(function(e){
    el.innerHTML='<div style="color:#fca5a5;font-size:9px">Error: '+(e.message||e)+'</div>';
  });
}

function wfDeleteGalleryRun(runId){
  if(!confirm('Delete this run permanently?'))return;
  fetch(B+'/api/gallery/run?id='+encodeURIComponent(runId),{method:'DELETE'}).then(function(r){return r.json()}).then(function(d){
    if(d.ok)wfLoadGallery();
    else alert('Delete failed: '+(d.error||''));
  });
}

function wfDownloadGalleryRun(runId,btn){
  if(typeof JSZip==='undefined'){alert('JSZip not loaded. Please reload page.');return}
  var origText=btn?btn.textContent:'';
  if(btn){btn.textContent='Zipping...';btn.disabled=true}
  fetch(B+'/api/gallery/run?id='+encodeURIComponent(runId)).then(function(r){return r.json()}).then(function(d){
    if(!d.ok){alert('Load failed: '+(d.error||''));if(btn){btn.textContent=origText;btn.disabled=false}return}
    var zip=new JSZip();
    var count=0;
    var listing=d.images&&d.images.listing||{};
    var listingFolder=zip.folder('listing_images');
    Object.keys(listing).forEach(function(k){
      var blob=_dataUrlToBlob(listing[k]);
      if(blob){listingFolder.file(k+'.png',blob);count++}
    });
    var desk=d.images&&d.images.aplus_desk||[];
    var mob=d.images&&d.images.aplus_mob||[];
    var aplusDesk=zip.folder('aplus_desktop');
    var aplusMob=zip.folder('aplus_mobile');
    for(var i=0;i<Math.max(desk.length,mob.length);i++){
      if(desk[i]){var bd=_dataUrlToBlob(desk[i]);if(bd){aplusDesk.file('aplus_'+(i+1)+'_desktop.png',bd);count++}}
      if(mob[i]){var bm=_dataUrlToBlob(mob[i]);if(bm){aplusMob.file('aplus_'+(i+1)+'_mobile.png',bm);count++}}
    }
    if(!count){alert('No images in this run.');if(btn){btn.textContent=origText;btn.disabled=false}return}
    var titleSafe=(d.productTitle||'run').replace(/[^a-zA-Z0-9_-]/g,'_').substring(0,60);
    zip.generateAsync({type:'blob'}).then(function(content){
      var a=document.createElement('a');
      a.href=URL.createObjectURL(content);
      a.download=titleSafe+'_'+runId+'.zip';
      a.click();
      URL.revokeObjectURL(a.href);
      if(btn){btn.textContent=origText;btn.disabled=false}
    });
  }).catch(function(e){
    alert('Error: '+(e.message||e));
    if(btn){btn.textContent=origText;btn.disabled=false}
  });
}

// Hook: load gallery when Gallery step is opened
(function(){
  var origWfNextStep=typeof wfNextStep==='function'?wfNextStep:null;
  window.wfNextStep=function(stepId){
    if(origWfNextStep)origWfNextStep.call(this,stepId);
    if(stepId==='wf-gallery')wfLoadGallery();
  };
})();

// Initialize product type UI on load
(function(){
  if(typeof switchProductType==='function'){
    // Apply saved state after DOM ready
    var applyType=function(){try{switchProductType(_wfProductType||'pod')}catch(e){}};
    if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',applyType);
    else setTimeout(applyType,200);
  }
})();

// ============ CUSTOM IMAGE TAB ============
var _custImgRefs=[]; // array of dataURLs
var _custImgOut=[];  // array of {dataUrl, prompt, model, ts}

function custImgAddRefs(ev){
  var files=ev.target.files;
  if(!files||!files.length)return;
  var n=files.length,done=0;
  for(var i=0;i<files.length;i++){
    (function(file){
      var r=new FileReader();
      r.onload=function(){
        _custImgRefs.push(r.result);
        done++;
        if(done>=n){custImgRenderRefs();ev.target.value=''}
      };
      r.readAsDataURL(file);
    })(files[i]);
  }
}

function custImgRenderRefs(){
  var wrap=document.getElementById('custImgRefs');
  var empty=document.getElementById('custImgRefsEmpty');
  document.getElementById('custImgRefCount').textContent='('+_custImgRefs.length+')';
  if(!_custImgRefs.length){if(empty)empty.style.display='';wrap.innerHTML='<div id="custImgRefsEmpty" style="color:#64748b;font-size:10px;padding:20px;width:100%;text-align:center">No reference images yet</div>';return}
  var html='';
  for(var i=0;i<_custImgRefs.length;i++){
    html+='<div style="position:relative;width:64px;height:64px;border-radius:4px;overflow:hidden;border:1px solid #334155">'
      +'<img src="'+_custImgRefs[i]+'" style="width:100%;height:100%;object-fit:cover">'
      +'<button onclick="custImgRemoveRef('+i+')" style="position:absolute;top:2px;right:2px;width:16px;height:16px;border:none;background:#ef4444cc;color:#fff;border-radius:50%;font-size:10px;line-height:1;cursor:pointer;padding:0">×</button>'
      +'</div>';
  }
  wrap.innerHTML=html;
}

function custImgRemoveRef(i){
  _custImgRefs.splice(i,1);
  custImgRenderRefs();
}

function custImgClearRefs(){
  _custImgRefs=[];
  custImgRenderRefs();
}

function custImgClearOutput(){
  _custImgOut=[];
  _custImgSelected=[];
  custImgRenderOutput();
}

function custImgRenderOutput(){
  var wrap=document.getElementById('custImgOutput');
  document.getElementById('custImgOutCount').textContent='('+_custImgOut.length+')';
  if(!_custImgOut.length){wrap.innerHTML='<div id="custImgOutputEmpty" style="color:#64748b;font-size:11px;padding:60px 20px;text-align:center;grid-column:1/-1">No images generated yet. Fill in the prompt and click Generate.</div>';_custImgUpdateBulkBar();return}
  var html='';
  for(var i=_custImgOut.length-1;i>=0;i--){
    var it=_custImgOut[i];
    var ts=new Date(it.ts).toLocaleTimeString();
    var checked=_custImgSelected.indexOf(i)>=0?' checked':'';
    html+='<div style="background:#1e293b;border:1px solid #334155;border-radius:6px;overflow:hidden;position:relative">'
      +'<label style="position:absolute;top:6px;left:6px;background:#0f172acc;backdrop-filter:blur(2px);padding:3px 5px;border-radius:4px;display:flex;align-items:center;gap:4px;cursor:pointer;z-index:2;border:1px solid #475569" title="Select for Bulk Redesign">'
      +'<input type="checkbox" data-cust-idx="'+i+'" onchange="_custImgToggleSelect('+i+',this.checked)"'+checked+' style="width:13px;height:13px;accent-color:#a78bfa;cursor:pointer;margin:0">'
      +'</label>'
      +'<img src="'+it.dataUrl+'" style="width:100%;display:block;aspect-ratio:1;object-fit:contain;background:#0f172a">'
      +'<div style="padding:6px 8px;display:flex;justify-content:space-between;align-items:center;gap:6px">'
      +'<div style="font-size:9px;color:#64748b;font-family:\'Fira Code\',monospace;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">'+it.model+' · '+ts+'</div>'
      +'<div style="display:flex;gap:4px;flex-shrink:0">'
      +'<button onclick="custImgUseAsRef('+i+')" title="Use as reference" style="background:#334155;color:#a78bfa;border:none;padding:3px 6px;border-radius:3px;font-size:9px;cursor:pointer">↻</button>'
      +'<button onclick="custImgDownload('+i+')" title="Download" style="background:#334155;color:#86efac;border:none;padding:3px 6px;border-radius:3px;font-size:9px;cursor:pointer">↓</button>'
      +'</div></div></div>';
  }
  wrap.innerHTML=html;
  _custImgUpdateBulkBar();
}

// ── Bulk Redesign for Custom Image ──────────────────────────────────────────
var _custImgSelected=[];

function _custImgToggleSelect(idx,on){
  var pos=_custImgSelected.indexOf(idx);
  if(on&&pos<0)_custImgSelected.push(idx);
  else if(!on&&pos>=0)_custImgSelected.splice(pos,1);
  _custImgUpdateBulkBar();
}

function _custImgUpdateBulkBar(){
  var bar=document.getElementById('custImgBulkBar');
  var cnt=document.getElementById('custImgBulkCount');
  if(!bar)return;
  // Drop selections that no longer have an item (after Clear/Delete)
  _custImgSelected=_custImgSelected.filter(function(i){return _custImgOut[i]});
  if(_custImgSelected.length>0){
    bar.style.display='block';
    if(cnt)cnt.textContent=String(_custImgSelected.length);
  }else{
    bar.style.display='none';
  }
}

function custImgBulkSelectAll(){
  _custImgSelected=_custImgOut.map(function(_,i){return i});
  custImgRenderOutput();
}
function custImgBulkClearSelection(){
  _custImgSelected=[];
  custImgRenderOutput();
}

function custImgBulkRedesign(){
  var ta=document.getElementById('custImgBulkPrompt');
  var st=document.getElementById('custImgBulkStatus');
  var btn=document.getElementById('custImgBulkBtn');
  var bulkPrompt=ta?ta.value.trim():'';
  if(!bulkPrompt){if(st)st.innerHTML='<span style="color:#fca5a5">Nhập prompt trước.</span>';return}
  if(!_custImgSelected.length){if(st)st.innerHTML='<span style="color:#fca5a5">Tick ít nhất 1 ảnh.</span>';return}
  var model=document.getElementById('custImgModel').value;
  var aspect=document.getElementById('custImgAspect').value;
  var resolution=document.getElementById('custImgResolution').value;
  var indexes=_custImgSelected.slice();
  var total=indexes.length,done=0,errors=0;
  if(btn){btn.disabled=true;btn.style.opacity='0.6'}
  if(st)st.innerHTML='<span style="color:#fbbf24">Redesigning 0/'+total+'...</span>';
  // Edit prompt prefix tells the model to keep original layout but apply changes
  var editPrefix='I am providing the PREVIOUS version of this image as the FIRST reference. Keep the same overall composition, layout, palette, and style — apply ONLY the edits described below.\n\nEDITS:\n';
  indexes.forEach(function(srcIdx){
    var src=_custImgOut[srcIdx];
    if(!src){done++;errors++;return}
    var refs=[src.dataUrl];
    _custImgCallAPI(editPrefix+bulkPrompt,model,aspect,resolution,refs,function(err,dataUrl){
      done++;
      if(err){
        errors++;
      }else{
        _custImgOut.push({dataUrl:dataUrl,prompt:'[Bulk redesign] '+bulkPrompt,model:model,ts:Date.now(),sourceIdx:srcIdx});
        custImgRenderOutput();
      }
      if(st){
        if(done<total)st.innerHTML='<span style="color:#fbbf24">Redesigning '+done+'/'+total+'...</span>';
        else st.innerHTML='<span style="color:'+(errors?'#fbbf24':'#6ee7b7')+'">Done — '+(total-errors)+'/'+total+' redesigned'+(errors?' ('+errors+' failed)':'')+'. New images added below.</span>';
      }
      if(done>=total){
        if(btn){btn.disabled=false;btn.style.opacity='1'}
      }
    });
  });
}

function custImgUseAsRef(i){
  var it=_custImgOut[i];if(!it)return;
  _custImgRefs.push(it.dataUrl);
  custImgRenderRefs();
}

function custImgDownload(i){
  var it=_custImgOut[i];if(!it)return;
  var a=document.createElement('a');a.href=it.dataUrl;
  a.download='custom_'+it.model.replace(/[^a-z0-9]/gi,'_')+'_'+it.ts+'.png';
  a.click();
}

function custImgGenerate(){
  var prompt=document.getElementById('custImgPrompt').value.trim();
  if(!prompt){alert('Please enter a prompt.');return}
  var model=document.getElementById('custImgModel').value;
  var aspect=document.getElementById('custImgAspect').value;
  var resolution=document.getElementById('custImgResolution').value;
  var count=Math.max(1,Math.min(4,parseInt(document.getElementById('custImgCount').value)||1));
  var fanoutEl=document.getElementById('custImgFanoutRefs');
  var fanout=!!(fanoutEl&&fanoutEl.checked);
  var btn=document.getElementById('custImgGenBtn');
  var status=document.getElementById('custImgStatus');

  // Build job list. Default: 1 job per `count`, all refs passed multimodal.
  // Fan-out mode: each ref → its own job (count multiplier still applies → total = refs.length * count).
  var jobs=[];
  if(fanout&&_custImgRefs.length>0){
    // Fan-out: exactly 1 output per ref. Count field is IGNORED in this mode.
    for(var ri=0;ri<_custImgRefs.length;ri++){
      jobs.push({refs:[_custImgRefs[ri]], refIdx:ri});
    }
  }else{
    for(var k=0;k<count;k++) jobs.push({refs:_custImgRefs.slice(), refIdx:null});
  }
  var total=jobs.length;
  if(!total){alert('No jobs to run.');return}

  btn.disabled=true;btn.style.opacity='0.6';
  var done=0;
  var labelMode=fanout&&_custImgRefs.length>0?(' (fan-out: 1 per ref, '+_custImgRefs.length+' ref'+(_custImgRefs.length>1?'s':'')+', synced)'):'';
  status.innerHTML='<span style="color:#fbbf24">Generating 0/'+total+labelMode+'...</span>';

  var SYNC_PROMPT_PREFIX='REDESIGN SYNC: An ANCHOR image (LAST attached reference) shows the redesigned result already produced for a sibling output in this same batch. Anything that was ADDED, CHANGED, or REPLACED during the redesign in the anchor MUST appear IDENTICALLY in this output — including (but not limited to):\n'
    +'- NEW PERSON IDENTITY: same face (eyes, nose, mouth, eyebrows), same skin tone, same hair color + style, same age, same gender.\n'
    +'- NEW TEXT: any new wording must be COPIED VERBATIM from the anchor — same letters, same font family, same weight, same case, same color, same placement style.\n'
    +'- NEW SHAPE / SILHOUETTE: any reshaped product, frame, badge, or graphic must use the EXACT same outline as in the anchor.\n'
    +'- NEW COLOR PALETTE / PATTERN / DESIGN: same hues, same gradient, same pattern motifs, same accent colors.\n'
    +'- NEW DECORATIVE ELEMENTS: any added icons, stickers, borders, callouts must be identical in both shape and styling.\n\n'
    +'Only elements coming from the FIRST attached reference (the original being redesigned) — original layout zones, original body pose, original framing/composition, original scene context — should follow that first reference. The anchor is the canonical source for ALL design choices the redesign introduces; apply them consistently across the batch.\n\n'
    +'USER PROMPT:\n';

  var doFanout=fanout&&_custImgRefs.length>0;

  if(doFanout){
    // Sequential: first job produces an anchor, subsequent jobs receive [own ref, anchor] + sync prompt
    var anchorDataUrl=null;
    var failedAny=false;
    var runJob=function(idx){
      if(idx>=jobs.length){
        btn.disabled=false;btn.style.opacity='1';
        if(!failedAny)status.innerHTML='<span style="color:#6ee7b7">Done — '+total+' image'+(total>1?'s':'')+labelMode+'</span>';
        return;
      }
      var job=jobs[idx];
      var jobRefs=job.refs.slice();
      var jobPrompt=prompt;
      if(anchorDataUrl){
        // Append anchor as the LAST ref + add sync prefix
        jobRefs.push(anchorDataUrl);
        jobPrompt=SYNC_PROMPT_PREFIX+prompt;
      }
      _custImgCallAPI(jobPrompt,model,aspect,resolution,jobRefs,function(err,dataUrl){
        done++;
        status.innerHTML='<span style="color:#fbbf24">Generating '+done+'/'+total+labelMode+'...</span>';
        if(err){
          failedAny=true;
          status.innerHTML='<span style="color:#fca5a5">'+err+'</span>';
        }else{
          if(!anchorDataUrl)anchorDataUrl=dataUrl; // first success becomes the identity anchor
          var meta={dataUrl:dataUrl,prompt:prompt,model:model,ts:Date.now(),refIdx:job.refIdx};
          _custImgOut.push(meta);
          custImgRenderOutput();
        }
        runJob(idx+1);
      });
    };
    runJob(0);
  }else{
    // Multimodal mode (no fanout): keep parallel behaviour
    jobs.forEach(function(job){
      _custImgCallAPI(prompt,model,aspect,resolution,job.refs,function(err,dataUrl){
        done++;
        status.innerHTML='<span style="color:#fbbf24">Generating '+done+'/'+total+labelMode+'...</span>';
        if(err){
          status.innerHTML='<span style="color:#fca5a5">'+err+'</span>';
        }else{
          var meta={dataUrl:dataUrl,prompt:prompt,model:model,ts:Date.now()};
          if(job.refIdx!==null)meta.refIdx=job.refIdx;
          _custImgOut.push(meta);
          custImgRenderOutput();
        }
        if(done>=total){
          btn.disabled=false;btn.style.opacity='1';
          if(!/color:#fca5a5/.test(status.innerHTML))status.innerHTML='<span style="color:#6ee7b7">Done — '+total+' image'+(total>1?'s':'')+labelMode+'</span>';
        }
      });
    });
  }
}

function _custImgCallAPI(prompt,model,aspect,resolution,refs,callback){
  var cfg=getImageConfig();
  var aspectForSize=aspect;
  var openaiSize='1024x1024';
  if(aspect==='16:9')openaiSize='1792x1024';
  else if(aspect==='9:16')openaiSize='1024x1792';
  else if(aspect==='4:3')openaiSize='1536x1024';
  else if(aspect==='3:4')openaiSize='1024x1536';

  if(model.indexOf('imagen')===0){
    if(!cfg.geminiKey){callback('Error: Gemini API key not set (Listing Images → Config)');return}
    var params={sampleCount:1,aspectRatio:aspect};
    if(resolution==='2K')params.imageSize='2K';
    fetch('https://generativelanguage.googleapis.com/v1beta/models/'+model+':predict?key='+cfg.geminiKey,{
      method:'POST',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({instances:[{prompt:prompt}],parameters:params})
    }).then(function(r){return r.json()}).then(function(d){
      if(d.predictions&&d.predictions[0]){
        _trackApiUsage({model:model,kind:'image',cost:_imageCost(model,1),n:1});
        callback(null,'data:image/png;base64,'+d.predictions[0].bytesBase64Encoded);
      }
      else callback('API: '+(d.error&&d.error.message||JSON.stringify(d).substring(0,200)));
    }).catch(function(e){callback('Network: '+(e&&e.message||String(e)))});
  }else if(model.indexOf('gemini')===0){
    if(!cfg.geminiKey){callback('Error: Gemini API key not set (Listing Images → Config)');return}
    var genConfig={responseModalities:['IMAGE'],imageConfig:{aspectRatio:aspect,imageSize:resolution}};
    var contentParts=[{text:prompt}];
    (refs||[]).forEach(function(du){
      if(!du)return;var m=du.match(/^data:([^;]+);base64,(.+)$/);
      if(m)contentParts.push({inlineData:{mimeType:m[1],data:m[2]}});
    });
    var body;try{body=JSON.stringify({contents:[{parts:contentParts}],generationConfig:genConfig})}
    catch(e){callback('Error: image data too large');return}
    fetch('https://generativelanguage.googleapis.com/v1beta/models/'+model+':generateContent?key='+cfg.geminiKey,{
      method:'POST',headers:{'Content-Type':'application/json'},body:body
    }).then(function(r){return r.json()}).then(function(d){
      var cand=d.candidates&&d.candidates[0];
      var parts=cand&&cand.content&&cand.content.parts;
      if(parts&&parts.length){
        for(var i=0;i<parts.length;i++){
          if(parts[i].inlineData){
            _trackApiUsage({model:model,kind:'image',cost:_imageCost(model,1),n:1});
            callback(null,'data:'+parts[i].inlineData.mimeType+';base64,'+parts[i].inlineData.data);return
          }
        }
        callback('No image in response. Finish: '+(cand.finishReason||'unknown'));
      }else{
        var reason=cand&&(cand.finishReason||cand.safetyRatings&&'safety block');
        callback('API: '+(reason?'Blocked ('+reason+')':(d.error&&d.error.message)||JSON.stringify(d).substring(0,200)));
      }
    }).catch(function(e){callback('Network: '+(e&&e.message||String(e)))});
  }else{
    var _ak=_imgApiKey(model,cfg);
    if(!_ak){callback('Error: '+_imgKeyLabel(model)+' API key not set (Listing Images → Config)');return}
    var hasRefs=refs&&refs.length&&model.indexOf('gpt-image')===0;
    if(hasRefs){
      var fd=new FormData();
      fd.append('model',_imgRealModel(model));fd.append('prompt',prompt);fd.append('n','1');fd.append('size',openaiSize);
      var added=0;
      for(var i=0;i<refs.length;i++){
        var du=refs[i];if(!du)continue;
        var m=du.match(/^data:([^;]+);base64,(.+)$/);if(!m)continue;
        try{
          var bin=atob(m[2]);var arr=new Uint8Array(bin.length);
          for(var j=0;j<bin.length;j++)arr[j]=bin.charCodeAt(j);
          var ext=m[1]==='image/jpeg'?'jpg':m[1]==='image/webp'?'webp':'png';
          fd.append('image[]',new Blob([arr],{type:m[1]}),'ref'+i+'.'+ext);
          added++;
        }catch(e){}
      }
      if(!added){callback('Error: could not encode reference images');return}
      fetch(_imgEditUrl(model),{
        method:'POST',headers:{'Authorization':'Bearer '+_ak},body:fd
      }).then(function(r){return r.json()}).then(function(d){
        if(d.data&&d.data[0]&&d.data[0].b64_json){
          _trackApiUsage({model:model,kind:'image',cost:_imageCost(model,1),n:1});
          callback(null,'data:image/png;base64,'+d.data[0].b64_json);
        }
        else callback('API: '+(d.error&&d.error.message||JSON.stringify(d).substring(0,200)));
      }).catch(function(e){callback('Network: '+(e&&e.message||String(e)))});
    }else{
      fetch(_imgGenUrl(model),{
        method:'POST',headers:{'Content-Type':'application/json','Authorization':'Bearer '+_ak},
        body:JSON.stringify({model:_imgRealModel(model),prompt:prompt,n:1,size:openaiSize,response_format:'b64_json'})
      }).then(function(r){return r.json()}).then(function(d){
        if(d.data&&d.data[0]){
          _trackApiUsage({model:model,kind:'image',cost:_imageCost(model,1),n:1});
          callback(null,'data:image/png;base64,'+d.data[0].b64_json);
        }
        else callback('API: '+(d.error&&d.error.message||JSON.stringify(d).substring(0,200)));
      }).catch(function(e){callback('Network: '+(e&&e.message||String(e)))});
    }
  }
}

// ============ AMAZON CUSTOMIZE IMPORT (Custom Image tab) ============
var _custAmzScraped=null; // last scraped data

function custAmzScrape(debug){
  var input=document.getElementById('custAmzUrl');
  var u=(input.value||'').trim();
  if(!u){alert('Paste an Amazon product URL first.');return}
  if(!/amazon\./.test(u)){alert('Only Amazon URLs are supported.');return}
  var btn=document.getElementById('custAmzScrapeBtn');
  var dbtn=document.getElementById('custAmzScrapeDebugBtn');
  var status=document.getElementById('custAmzStatus');
  btn.disabled=true;btn.style.opacity='0.6';
  if(dbtn){dbtn.disabled=true;dbtn.style.opacity='0.6'}
  if(debug){
    status.innerHTML='<span style="color:#fbbf24">DEBUG: Edge window is opening with DevTools. Browser stays open ~120s after scraping — inspect DOM there. Waiting up to 5 min...</span>';
  }else{
    status.innerHTML='<span style="color:#fbbf24">Scraping customize panel (may take 30-60s)...</span>';
  }
  var qs='url='+encodeURIComponent(u)+(debug?'&debug=1':'');
  var startedAt=Date.now();
  // Use async job pattern: start → poll. Listings with nested gender popovers
  // can take 5+ min, well past Cloudflare tunnel's ~100s HTTP timeout.
  fetch(B+'/api/scrape_customize_start?'+qs, { method: 'POST' })
    .then(function(r){ return r.json(); })
    .then(function(s){
      if(!s||!s.ok||!s.job_id) throw new Error('Failed to start job: '+(s&&s.error||'unknown'));
      var jobId=s.job_id;
      return new Promise(function(resolve, reject){
        var pollCount=0;
        function poll(){
          fetch(B+'/api/scrape_customize_jobs/'+jobId)
            .then(function(r){ return r.json(); })
            .then(function(j){
              var elapsed=((Date.now()-startedAt)/1000).toFixed(1);
              if(!j||!j.ok){ reject(new Error('Poll failed: '+(j&&j.error||'job not found'))); return; }
              if(j.status==='running'){
                pollCount++;
                // Update status line every poll so user sees progress
                if(pollCount%2===0){
                  status.innerHTML='<span style="color:#fbbf24">Scraping customize panel... '+elapsed+'s elapsed (this listing has many options, may take 3-6 min)</span>';
                }
                setTimeout(poll, 3000);
                return;
              }
              if(j.status==='done' && j.result){ resolve(j.result); return; }
              reject(new Error(j.error||'Scrape failed after '+elapsed+'s'));
            })
            .catch(function(e){ reject(e); });
        }
        poll();
      });
    })
    .then(function(d){
      btn.disabled=false;btn.style.opacity='1';
      if(dbtn){dbtn.disabled=false;dbtn.style.opacity='1'}
      if(!d.ok){status.innerHTML='<span style="color:#fca5a5">'+(d.error||'Failed')+'</span>';return}
      _custAmzScraped=d;
      var sections=d.sections||[];
      if(!sections.length){
        var dbg=[];
        dbg.push('ASIN: '+(d.asin||'—'));
        dbg.push('ZIP changed to 90009: '+(d.zip_changed?'yes':'NO'));
        if(d.zip_report){
          var zr=d.zip_report;
          dbg.push('&nbsp;&nbsp;ZIP steps: deliverBtn='+(zr.deliver_to_clicked?'✓':'✗')
            +' input='+(zr.zip_input_found?'✓':'✗')+' filled='+(zr.zip_filled?'✓':'✗')
            +' apply='+(zr.apply_clicked?'✓':'✗')+' done='+(zr.done_clicked?'✓':'✗')
            +' (stopped at: '+(zr.step||'?')+')');
          if(zr.error)dbg.push('&nbsp;&nbsp;ZIP error: '+zr.error);
          if(zr.chip_text_after)dbg.push('&nbsp;&nbsp;Location chip after: '+zr.chip_text_after);
        }
        dbg.push('Clicked: '+(d.customize_opened?'yes':'NO'));
        dbg.push('Navigated after click: '+(d.nav_after_click?'yes':'no'));
        dbg.push('Final URL: '+(d.final_url||'—'));
        dbg.push('Frames checked: '+(d.frames_checked||0));
        if(d.click_report){
          var cr=d.click_report;
          dbg.push('Click report: tried=['+((cr.tried||[]).join(',')||'—')+'] role_count='+(cr.role_count||0)+' text_count='+(cr.text_count||0));
          if(cr.error)dbg.push('Click error: '+cr.error);
        }
        if(d.sections===undefined||d.sections.length===0){
          // Also show root info if extractor returned no sections
          if(d.root_info){
            var ri=d.root_info;
            dbg.push('Popover root: tag='+ri.tag+' id='+ri.id+' role='+(ri.role||'')+' area='+ri.area+' text="'+((ri.textHead||'').substring(0,120))+'..."');
          }
        }
        if(d.iframe_urls&&d.iframe_urls.length)dbg.push('Iframes found:<br>&nbsp;&nbsp;'+d.iframe_urls.join('<br>&nbsp;&nbsp;'));
        status.innerHTML='<span style="color:#fbbf24">No sections extracted. Check details below.</span>';
        document.getElementById('custAmzSections').innerHTML=
          '<div style="background:#1e293b;border:1px solid #fbbf2440;border-radius:6px;padding:10px;font-size:10px;color:#94a3b8;font-family:\'Fira Code\',monospace;line-height:1.6">'
          +'<div style="color:#fbbf24;font-weight:700;margin-bottom:6px">DEBUG</div>'
          +dbg.join('<br>')
          +(d.debug_popover_html?'<details style="margin-top:8px" open><summary style="cursor:pointer;color:#6ee7b7">Popover containers found (post-click)</summary><pre style="white-space:pre-wrap;word-break:break-all;color:#64748b;font-size:9px;max-height:300px;overflow:auto">'+_escapeHtml(d.debug_popover_html)+'</pre></details>':'')
          +(d.debug_button_html?'<details style="margin-top:8px"><summary style="cursor:pointer;color:#a78bfa">Customize button matches</summary><pre style="white-space:pre-wrap;word-break:break-all;color:#64748b;font-size:9px;max-height:200px;overflow:auto">'+_escapeHtml(d.debug_button_html)+'</pre></details>':'')
          +(d.debug_html_head?'<details style="margin-top:6px"><summary style="cursor:pointer;color:#a78bfa">Final page HTML (first 4KB)</summary><pre style="white-space:pre-wrap;word-break:break-all;color:#64748b;font-size:9px;max-height:300px;overflow:auto">'+_escapeHtml(d.debug_html_head)+'</pre></details>':'')
          +'</div>';
        return;
      }
      status.innerHTML='<span style="color:#6ee7b7">'+sections.length+' section'+(sections.length>1?'s':'')+' found for: '+((d.title||'').substring(0,60))+'</span>';
      custAmzRenderSections(sections);
    })
    .catch(function(e){
      btn.disabled=false;btn.style.opacity='1';
      if(dbtn){dbtn.disabled=false;dbtn.style.opacity='1'}
      status.innerHTML='<span style="color:#fca5a5">Error: '+(e.message||e)+'</span>';
    });
}

function custAmzRenderSections(sections){
  var wrap=document.getElementById('custAmzSections');
  var html='';
  // ─── Action bar (2 rows) ───
  // Row 1: image-selection bulk actions (refs / ZIP)
  // Row 2: full-data export (JSON / CSV / form preview) — for Amazon listing auto-fill
  var BTN_BASE='border:none;padding:5px 10px;border-radius:4px;font-size:10px;font-weight:600;cursor:pointer;transition:all .2s ease-out;font-family:\'Fira Sans\',sans-serif';
  var ICON_DL='<svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-2px;margin-right:4px"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>';
  var ICON_EYE='<svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-2px;margin-right:4px"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>';
  var ICON_REF='<svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-2px;margin-right:4px"><rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="1.5"/><polyline points="21 15 16 10 5 21"/></svg>';
  var ICON_ZIP='<svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-2px;margin-right:4px"><path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z"/></svg>';

  html+='<div style="display:flex;flex-direction:column;gap:6px;margin-bottom:10px;padding:8px 10px;background:#1e293b;border-radius:6px;border:1px solid #334155">'
    +'<div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap">'
      +'<span style="font-size:9px;color:#64748b;text-transform:uppercase;letter-spacing:.5px;font-weight:700">Images</span>'
      +'<button onclick="custAmzBulkAction(\'refs\')" style="background:#a78bfa;color:#0f172a;'+BTN_BASE+'" onmouseover="this.style.boxShadow=\'0 0 12px #a78bfa80\'" onmouseout="this.style.boxShadow=\'\'">'+ICON_REF+'Use as References</button>'
      +'<button onclick="custAmzBulkAction(\'download\')" style="background:#22c55e;color:#0f172a;'+BTN_BASE+'" onmouseover="this.style.boxShadow=\'0 0 12px #22c55e80\'" onmouseout="this.style.boxShadow=\'\'">'+ICON_ZIP+'Download ZIP</button>'
      +'<button onclick="custAmzSelectAll(true)" style="background:transparent;color:#94a3b8;border:1px solid #334155;padding:5px 10px;border-radius:4px;font-size:10px;cursor:pointer;transition:.2s">Select all</button>'
      +'<button onclick="custAmzSelectAll(false)" style="background:transparent;color:#94a3b8;border:1px solid #334155;padding:5px 10px;border-radius:4px;font-size:10px;cursor:pointer;transition:.2s">Clear</button>'
      +'<span id="custAmzSelCount" style="margin-left:auto;font-size:10px;color:#64748b;font-family:\'Fira Code\',monospace">0 selected</span>'
    +'</div>'
    +'<div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;padding-top:6px;border-top:1px dashed #334155">'
      +'<span style="font-size:9px;color:#64748b;text-transform:uppercase;letter-spacing:.5px;font-weight:700">Full Data</span>'
      +'<button onclick="custAmzExportForm(\'json\')" title="Download full structured JSON — all fields, options, images, placeholders, max lengths, required flags" style="background:#6366f1;color:#fff;'+BTN_BASE+'" onmouseover="this.style.boxShadow=\'0 0 12px #6366f1aa\'" onmouseout="this.style.boxShadow=\'\'">'+ICON_DL+'Export JSON</button>'
      +'<button onclick="custAmzExportForm(\'csv\')" title="Download flat CSV — one row per option, easy spreadsheet auto-fill" style="background:#3b82f6;color:#fff;'+BTN_BASE+'" onmouseover="this.style.boxShadow=\'0 0 12px #3b82f6aa\'" onmouseout="this.style.boxShadow=\'\'">'+ICON_DL+'Export CSV</button>'
      +'<button onclick="custAmzExportForm(\'bundle\')" title="ZIP bundle: JSON + CSV + all images organized by section folder" style="background:#F59E0B;color:#0f172a;'+BTN_BASE+'" onmouseover="this.style.boxShadow=\'0 0 12px #F59E0Baa\'" onmouseout="this.style.boxShadow=\'\'">'+ICON_DL+'Export Bundle (ZIP)</button>'
      +'<button onclick="custAmzPreviewForm()" title="Preview the auto-fill form — see exactly what data each field needs" style="background:transparent;color:#a78bfa;border:1px solid #a78bfa;'+BTN_BASE.replace('font-weight:600','font-weight:700').replace('cursor:pointer','cursor:pointer')+'" onmouseover="this.style.background=\'#a78bfa20\'" onmouseout="this.style.background=\'transparent\'">'+ICON_EYE+'Preview Form</button>'
      +'<span style="margin-left:auto;font-size:10px;color:#64748b;font-family:\'Fira Code\',monospace">'+sections.length+' field'+(sections.length>1?'s':'')+'</span>'
    +'</div>'
    +'</div>';

  sections.forEach(function(sec,si){
    // Required/Optional badge in header (from sec.required, set by Amazon "*" prefix)
    var isReq=!!sec.required;
    var reqBadge=isReq
      ?'<span style="background:#ef444425;color:#ef4444;font-size:9px;font-weight:700;padding:2px 7px;border-radius:3px;text-transform:uppercase;letter-spacing:.4px;margin-left:8px;vertical-align:1px">Required</span>'
      :'<span style="background:#64748b25;color:#94a3b8;font-size:9px;font-weight:600;padding:2px 7px;border-radius:3px;text-transform:uppercase;letter-spacing:.4px;margin-left:8px;vertical-align:1px">Optional</span>';
    html+='<div style="background:#1e293b;border:1px solid '+(isReq?'#ef444433':'#334155')+';border-radius:6px;padding:10px;margin-bottom:8px">'
      +'<div style="font-size:11px;font-weight:700;color:#a78bfa;text-transform:uppercase;letter-spacing:.5px;margin-bottom:8px;display:flex;align-items:center;flex-wrap:wrap">'
        +'<span>'+_escapeHtml(sec.label)+'</span>'
        +reqBadge
        +'<span style="font-size:9px;color:#64748b;font-weight:400;margin-left:auto;font-family:\'Fira Code\',monospace;text-transform:none;letter-spacing:0">'+(sec.kind||'options')+' · '+sec.options.length+'</span>'
      +'</div>';
    if(sec.kind==='file'){
      // Photo upload preview card
      var fo=sec.options[0]||{};
      html+='<div style="display:flex;flex-direction:column;gap:6px;background:#0f172a;border:1px dashed #ec489960;border-radius:5px;padding:12px;align-items:center">'
        +'<div style="display:flex;align-items:center;gap:8px;color:#ec4899">'
          +'<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="1.5"/><polyline points="21 15 16 10 5 21"/></svg>'
          +'<span style="font-size:11px;font-weight:700">Click or drag '+(fo.multiple?'photos':'a photo')+' here</span>'
        +'</div>'
        +'<div style="font-size:9px;color:#94a3b8;font-family:\'Fira Code\',monospace">accepts <span style="color:#22c55e">'+_escapeHtml(fo.accept||'image/*')+'</span>'+(fo.multiple?' · MULTIPLE':' · single file')+(fo.maxSize?' · max '+_escapeHtml(fo.maxSize):'')+'</div>'
        +(fo.helperText?'<div style="font-size:10px;color:#64748b;font-style:italic;text-align:center">'+_escapeHtml(fo.helperText)+'</div>':'')
      +'</div>';
    }else if(sec.kind==='select'){
      // Check if any options have preview_image → render as image grid; else as pills
      var hasPreview=sec.options.some(function(o){return o.preview_image});
      if(hasPreview){
        html+='<div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(110px,1fr));gap:7px">';
        sec.options.forEach(function(o){
          var price=o.price_modifier?'<span style="color:#22c55e;font-weight:700;font-size:9px">'+_escapeHtml(o.price_modifier)+'</span>':'';
          html+='<div style="background:#0f172a;border:1px solid #334155;border-radius:5px;overflow:hidden;transition:.2s" onmouseover="this.style.borderColor=\'#06b6d4\'" onmouseout="this.style.borderColor=\'#334155\'">'
            +(o.preview_image?'<img src="'+_escapeAttr(o.preview_image)+'" referrerpolicy="no-referrer" style="width:100%;aspect-ratio:1;object-fit:contain;background:#fff;display:block" onerror="this.style.display=\'none\'">':'<div style="aspect-ratio:1;display:flex;align-items:center;justify-content:center;color:#475569;font-size:10px">no preview</div>')
            +'<div style="padding:4px 6px;font-size:10px;color:#e2e8f0;font-family:\'Fira Code\',monospace;display:flex;justify-content:space-between;gap:4px"><span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">'+_escapeHtml(o.label)+'</span>'+price+'</div>'
          +'</div>';
        });
        html+='</div>';
      }else{
        html+='<div style="display:flex;flex-wrap:wrap;gap:4px">';
        sec.options.forEach(function(o){
          var priceTag=o.price_modifier?' <span style="color:#22c55e;font-weight:700">'+_escapeHtml(o.price_modifier)+'</span>':'';
          var oosTag=o.out_of_stock?' <span style="color:#ef4444">·OOS</span>':'';
          html+='<span style="background:#0f172a;color:#e2e8f0;padding:3px 8px;border-radius:3px;font-size:10px;font-family:\'Fira Code\',monospace;border:1px solid #334155">'+_escapeHtml(o.label)+priceTag+oosTag+'</span>';
        });
        html+='</div>';
      }
    }else if(sec.kind==='text'){
      sec.options.forEach(function(o){
        var meta=[];
        if(o.required)meta.push('<span style="color:#ef4444">REQUIRED</span>');
        if(o.multiline)meta.push('<span style="color:#06b6d4">MULTILINE</span>');
        if(o.maxLength)meta.push('max <span style="color:#22c55e">'+_escapeHtml(o.maxLength)+'</span> chars');
        if(o.minLength)meta.push('min <span style="color:#22c55e">'+_escapeHtml(o.minLength)+'</span>');
        if(o.defaultValue)meta.push('default <span style="color:#a78bfa">"'+_escapeHtml(o.defaultValue)+'"</span>');
        html+='<div style="font-size:10px;color:#94a3b8;background:#0f172a;border:1px dashed #334155;border-radius:5px;padding:8px 10px">'
          +'<div>Free-text input: <span style="color:#fbbf24;font-family:\'Fira Code\',monospace">'+_escapeHtml(o.placeholder||o.label)+'</span></div>'
          +(meta.length?'<div style="font-size:9px;margin-top:4px;display:flex;gap:10px;flex-wrap:wrap;font-family:\'Fira Code\',monospace">'+meta.join('<span style="color:#475569">·</span>')+'</div>':'')
          +(o.helperText?'<div style="font-size:10px;color:#64748b;font-style:italic;margin-top:3px">'+_escapeHtml(o.helperText)+'</div>':'')
        +'</div>';
      });
    }else{
      html+='<div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(120px,1fr));gap:8px">';
      sec.options.forEach(function(o,oi){
        var id='custAmz_'+si+'_'+oi;
        var priceTag=o.price_modifier?'<div style="position:absolute;top:4px;right:4px;background:#22c55e;color:#0f172a;font-size:9px;font-weight:700;padding:1px 5px;border-radius:3px;font-family:\'Fira Code\',monospace;z-index:2;box-shadow:0 1px 3px rgba(0,0,0,.4)">'+_escapeHtml(o.price_modifier)+'</div>':'';
        var oosTag=o.out_of_stock?'<div style="position:absolute;bottom:30px;left:0;right:0;background:#ef4444;color:#fff;font-size:9px;font-weight:700;text-align:center;padding:2px 0;z-index:2">OUT OF STOCK</div>':'';
        if(o.image){
          html+='<label style="background:#0f172a;border:1px solid '+(o.out_of_stock?'#ef444460':'#334155')+';border-radius:5px;overflow:hidden;cursor:pointer;position:relative;display:block;opacity:'+(o.out_of_stock?'0.6':'1')+'" onmouseover="this.style.borderColor=\'#a78bfa\'" onmouseout="this.style.borderColor=\''+(o.out_of_stock?'#ef444460':'#334155')+'\'">'
            +'<input type="checkbox" class="custAmzChk" data-img="'+_escapeAttr(o.image)+'" data-label="'+_escapeAttr(sec.label+' — '+o.label)+'" id="'+id+'" style="position:absolute;top:4px;left:4px;z-index:2;width:14px;height:14px;accent-color:#a78bfa;cursor:pointer" onchange="custAmzUpdateSelCount()">'
            +priceTag+oosTag
            +'<img src="'+_escapeAttr(o.image)+'" style="width:100%;aspect-ratio:1;object-fit:cover;display:block" referrerpolicy="no-referrer" onerror="this.style.opacity=0.3">'
            +'<div style="padding:4px 6px;font-size:9px;color:#e2e8f0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis" title="'+_escapeAttr(o.label)+'">'+_escapeHtml(o.label||'(no label)')+'</div>'
            +'<div style="padding:0 6px 6px;display:flex;gap:3px">'
            +'<button onclick="event.preventDefault();custAmzUseRef(\''+_escapeAttr(o.image)+'\')" title="Add as reference image for Generate" style="flex:1;background:#a78bfa;color:#0f172a;border:none;padding:3px 0;border-radius:3px;font-size:9px;font-weight:700;cursor:pointer">Ref</button>'
            +'<button onclick="event.preventDefault();custAmzDownload(\''+_escapeAttr(o.image)+'\',\''+_escapeAttr(sec.label+'_'+o.label)+'\')" title="Download this image" style="flex:1;background:#22c55e;color:#0f172a;border:none;padding:3px 0;border-radius:3px;font-size:9px;font-weight:700;cursor:pointer">DL</button>'
            +'</div>'
            +'</label>';
        }else if(o.preview_image){
          // Render the dynamic preview (per-option canvas snapshot or URL) as a tile.
          // No DL/Ref buttons — previews are inline dataURLs, downloadable via Bundle.
          html+='<div style="background:#0f172a;border:1px solid '+(o.out_of_stock?'#ef444460':'#334155')+';border-radius:5px;overflow:hidden;position:relative;opacity:'+(o.out_of_stock?'0.6':'1')+';transition:.2s" onmouseover="this.style.borderColor=\'#06b6d4\'" onmouseout="this.style.borderColor=\''+(o.out_of_stock?'#ef444460':'#334155')+'\'">'
            +priceTag+oosTag
            +'<img src="'+_escapeAttr(o.preview_image)+'" style="width:100%;aspect-ratio:1;object-fit:contain;background:#fff;display:block" referrerpolicy="no-referrer" onerror="this.style.opacity=0.2">'
            +'<div style="padding:5px 7px;font-size:10px;color:#e2e8f0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;font-family:\'Fira Code\',monospace;border-top:1px solid #1e293b" title="'+_escapeAttr(o.label)+'">'+_escapeHtml(o.label||'(no label)')+'</div>'
          +'</div>';
        }else{
          var priceInlinePill=o.price_modifier?' <span style="color:#22c55e;font-weight:700">'+_escapeHtml(o.price_modifier)+'</span>':'';
          var oosInline=o.out_of_stock?' <span style="color:#ef4444">·OOS</span>':'';
          html+='<div style="background:#0f172a;border:1px solid '+(o.out_of_stock?'#ef444460':'#334155')+';border-radius:5px;padding:8px;font-size:10px;color:#94a3b8;opacity:'+(o.out_of_stock?'0.6':'1')+'">'+_escapeHtml(o.label)+priceInlinePill+oosInline+'</div>';
        }
      });
      html+='</div>';
    }
    html+='</div>';
  });
  wrap.innerHTML=html;
  custAmzUpdateSelCount();
}

function _escapeHtml(s){return String(s==null?'':s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;')}
function _escapeAttr(s){return String(s==null?'':s).replace(/&/g,'&amp;').replace(/"/g,'&quot;').replace(/'/g,'&#39;')}

function custAmzUpdateSelCount(){
  var n=document.querySelectorAll('.custAmzChk:checked').length;
  var el=document.getElementById('custAmzSelCount');
  if(el)el.textContent=n+' selected';
}

function custAmzSelectAll(v){
  document.querySelectorAll('.custAmzChk').forEach(function(c){c.checked=!!v});
  custAmzUpdateSelCount();
}

function custAmzUseRef(imgUrl){
  // Proxy-fetch the image → add to _custImgRefs
  var status=document.getElementById('custAmzStatus');
  status.innerHTML='<span style="color:#fbbf24">Fetching image...</span>';
  fetch(B+'/api/proxy_image?url='+encodeURIComponent(imgUrl))
    .then(function(r){return r.json()}).then(function(d){
      if(!d.ok){status.innerHTML='<span style="color:#fca5a5">Fetch failed: '+(d.error||'')+'</span>';return}
      _custImgRefs.push(d.dataUrl);
      custImgRenderRefs();
      status.innerHTML='<span style="color:#6ee7b7">Added to references ('+_custImgRefs.length+' total)</span>';
    });
}

function custAmzDownload(imgUrl,label){
  // Route via proxy_image so we get the MAX-RESOLUTION variant (server strips Amazon size tokens)
  // and bypass any Amazon hot-link/anchor download restriction.
  var status=document.getElementById('custAmzStatus');
  var safe=(label||'amazon_custom').replace(/[^a-zA-Z0-9_-]/g,'_').substring(0,80);
  if(status)status.innerHTML='<span style="color:#fbbf24">Downloading max-res...</span>';
  fetch(B+'/api/proxy_image?url='+encodeURIComponent(imgUrl))
    .then(function(r){return r.json()}).then(function(d){
      if(!d.ok){if(status)status.innerHTML='<span style="color:#fca5a5">Download failed: '+(d.error||'')+'</span>';return}
      var m=d.dataUrl.match(/^data:([^;]+);base64,(.+)$/);
      if(!m){if(status)status.innerHTML='<span style="color:#fca5a5">Bad image data</span>';return}
      var ext=m[1]==='image/jpeg'?'jpg':m[1]==='image/webp'?'webp':'png';
      var bin=atob(m[2]);var arr=new Uint8Array(bin.length);
      for(var j=0;j<bin.length;j++)arr[j]=bin.charCodeAt(j);
      var blob=new Blob([arr],{type:m[1]});
      var a=document.createElement('a');
      a.href=URL.createObjectURL(blob);
      a.download=safe+'.'+ext;
      document.body.appendChild(a);a.click();document.body.removeChild(a);
      setTimeout(function(){URL.revokeObjectURL(a.href)},2000);
      var kb=Math.round(arr.length/1024);
      if(status)status.innerHTML='<span style="color:#6ee7b7">Downloaded '+kb+' KB'+(d.upgraded?' (max-res)':'')+'</span>';
    });
}

// Strip Amazon size/format tokens from image URLs so exports point to the
// max-resolution original. Handles tokens like ._SS120_FMpng_FMpng_.png →
// .png, ._SL1500_.jpg → .jpg. Accepts lower+upper case (FMpng / FMjpg).
function _custAmzMaxResUrl(u){
  if(!u)return u;
  return String(u).replace(/\._[A-Za-z0-9_,]+_\./g,'.');
}

// ─── Build a clean auto-fill form structure from the scraped sections ───
// This is the shape consumers (Amazon listing tools, CSV importers, scripts) work with.
function custAmzBuildForm(){
  var d=_custAmzScraped;
  if(!d||!d.sections||!d.sections.length){return null}
  var fields=d.sections.map(function(sec,fIdx){
    var kind=sec.kind||'options';
    var opts=sec.options||[];
    var field={
      index:fIdx,
      label:(sec.label||'').replace(/\s*\((text input|dropdown|photo upload)\)\s*$/i,'').trim(),
      raw_label:sec.label||'',
      kind:kind,
      field_type:(kind==='text'?'text_input':(kind==='file'?'photo_upload':(kind==='select'?'dropdown':(opts.some(function(o){return o.image})?'image_swatch':'text_swatch')))),
      // Section-level required flag (from Amazon's "*" prefix on heading).
      // For text/file kinds, also true if any input within is required.
      required:!!sec.required,
      option_count:opts.length
    };
    if(kind==='text'){
      var o=opts[0]||{};
      field.input={
        placeholder:o.placeholder||'',
        default_value:o.defaultValue||'',
        max_length:o.maxLength||null,
        min_length:o.minLength||null,
        required:!!(o.required||sec.required),
        multiline:!!o.multiline,
        helper_text:o.helperText||''
      };
      // Bubble required up to field-level too for unified CSV
      if(field.input.required)field.required=true;
    }else if(kind==='file'){
      var fo=opts[0]||{};
      field.upload={
        accept:fo.accept||'image/*',
        multiple:!!fo.multiple,
        required:!!(fo.required||sec.required),
        max_size:fo.maxSize||null,
        helper_text:fo.helperText||''
      };
      if(field.upload.required)field.required=true;
    }else{
      // Options-style field (image swatch / text swatch / dropdown)
      field.options=opts.map(function(o,oi){
        var item={index:oi,label:o.label||'(no label)'};
        if(o.image)item.image_url=_custAmzMaxResUrl(o.image);
        // preview_image: dynamic per-option preview (Amazon canvas → dataURL, or URL).
        // This is what changes when the user selects different options inside the
        // customize popover — useful for auto-fill UIs to show selected-state preview.
        if(o.preview_image)item.preview_image=o.preview_image;
        if(o.value!==undefined&&o.value!==null&&o.value!=='')item.value=o.value;
        if(o.price_modifier)item.price_modifier=o.price_modifier;
        if(o.out_of_stock)item.out_of_stock=true;
        if(o.disabled)item.disabled=true;
        return item;
      });
    }
    return field;
  });
  return {
    meta:{
      asin:d.asin||'',
      title:d.title||'',
      url:d.url||'',
      platform:d.platform||'amazon',
      scraped_at:new Date().toISOString(),
      total_fields:fields.length,
      total_options:fields.reduce(function(s,f){return s+(f.options?f.options.length:1)},0)
    },
    fields:fields
  };
}

function _custAmzSafeName(s){return String(s||'export').replace(/[^a-zA-Z0-9_-]/g,'_').substring(0,60)}

function _custAmzTriggerDownload(blob,filename){
  var a=document.createElement('a');
  a.href=URL.createObjectURL(blob);
  a.download=filename;
  document.body.appendChild(a);a.click();document.body.removeChild(a);
  setTimeout(function(){URL.revokeObjectURL(a.href)},2000);
}

function _custAmzBuildCSV(form){
  // Flat CSV: one row per option / text input / photo upload
  var cols=['field_label','field_type','required','multiline','option_index','option_label','image_url','preview_image','value','placeholder','default_value','max_length','min_length','helper_text','price_modifier','out_of_stock','accept','multiple','max_size'];
  var esc=function(v){
    if(v===null||v===undefined||v===false)return '';
    if(v===true)return 'true';
    var s=String(v);
    if(/[",\n]/.test(s))return '"'+s.replace(/"/g,'""')+'"';
    return s;
  };
  var rows=[cols.join(',')];
  form.fields.forEach(function(f){
    if(f.kind==='text'){
      var inp=f.input||{};
      rows.push([
        esc(f.label),esc(f.field_type),esc(inp.required),esc(inp.multiline),
        '','','','','',
        esc(inp.placeholder),esc(inp.default_value),esc(inp.max_length),esc(inp.min_length),
        esc(inp.helper_text),'','','','',''
      ].join(','));
    }else if(f.kind==='file'){
      var up=f.upload||{};
      rows.push([
        esc(f.label),esc(f.field_type),esc(up.required),'',
        '','','','','',
        '','','','',
        esc(up.helper_text),'','',
        esc(up.accept),esc(up.multiple),esc(up.max_size)
      ].join(','));
    }else{
      (f.options||[]).forEach(function(o){
        // For dataURL previews (huge base64), keep CSV manageable: emit a short marker.
        // The full dataURL is in JSON + bundle. CSV consumers can re-link via index.
        var prev=o.preview_image||'';
        if(prev.length>500)prev='[canvas dataURL · '+prev.length+' bytes · see bundle/JSON]';
        rows.push([
          esc(f.label),esc(f.field_type),esc(f.required),'',
          esc(o.index),esc(o.label),esc(o.image_url||''),esc(prev),esc(o.value||''),
          '','','','','',
          esc(o.price_modifier||''),esc(o.out_of_stock||false),
          '','',''
        ].join(','));
      });
    }
  });
  return rows.join('\n');
}

function custAmzExportForm(kind){
  var status=document.getElementById('custAmzStatus');
  var form=custAmzBuildForm();
  if(!form){if(status)status.innerHTML='<span style="color:#fca5a5">No scraped data — run Scrape first.</span>';return}
  var base=_custAmzSafeName(form.meta.asin||form.meta.title||'amazon_customize');
  if(kind==='json'){
    var json=JSON.stringify(form,null,2);
    _custAmzTriggerDownload(new Blob([json],{type:'application/json;charset=utf-8'}),base+'_form.json');
    if(status)status.innerHTML='<span style="color:#6ee7b7">Exported JSON: '+form.fields.length+' fields · '+form.meta.total_options+' options</span>';
  }else if(kind==='csv'){
    var csv=_custAmzBuildCSV(form);
    _custAmzTriggerDownload(new Blob(['﻿'+csv],{type:'text/csv;charset=utf-8'}),base+'_form.csv');
    if(status)status.innerHTML='<span style="color:#6ee7b7">Exported CSV: '+form.fields.length+' fields</span>';
  }else if(kind==='bundle'){
    if(typeof JSZip==='undefined'){alert('JSZip not loaded. Reload the page.');return}
    if(status)status.innerHTML='<span style="color:#fbbf24">Building bundle (fetching images)...</span>';
    var zip=new JSZip();
    zip.file(base+'_form.json',JSON.stringify(form,null,2));
    zip.file(base+'_form.csv',_custAmzBuildCSV(form));
    // README inside the zip explaining the structure
    var readme='# '+(form.meta.title||form.meta.asin)+'\n\n'
      +'ASIN: '+form.meta.asin+'\nURL: '+form.meta.url+'\nScraped: '+form.meta.scraped_at+'\n\n'
      +'## Fields ('+form.fields.length+')\n\n'
      +form.fields.map(function(f,i){
        var reqTag=f.required?' [REQUIRED]':' [optional]';
        var line=(i+1)+'. **'+f.label+'** — '+f.field_type+reqTag;
        if(f.kind==='text'){
          var inp=f.input||{};
          line+='\n   - placeholder: '+(inp.placeholder||'')+(inp.max_length?' (max '+inp.max_length+' chars)':'')+(inp.multiline?' [multiline]':'');
          if(inp.helper_text)line+='\n   - hint: '+inp.helper_text;
        }else if(f.kind==='file'){
          var up=f.upload||{};
          line+='\n   - upload '+(up.multiple?'one or more files':'a single file')+' (accepts '+(up.accept||'image/*')+')'+(up.max_size?' [max '+up.max_size+']':'');
          if(up.helper_text)line+='\n   - hint: '+up.helper_text;
        }else{
          line+=' ('+f.option_count+' options)';
          (f.options||[]).forEach(function(o){
            line+='\n   - '+o.label+(o.price_modifier?' '+o.price_modifier:'')+(o.out_of_stock?' (out of stock)':'');
          });
        }
        return line;
      }).join('\n\n');
    zip.file('README.md',readme);
    // Collect images per section folder. Two sources:
    //   1) Swatch image (option.image_url) — proxy-fetched for max-res
    //   2) Preview image (option.preview_image) — may be a data URL (decoded inline)
    var imageJobs=[];
    form.fields.forEach(function(f){
      var folder=_custAmzSafeName(f.label);
      (f.options||[]).forEach(function(o,oi){
        if(f.field_type==='image_swatch'&&o.image_url){
          imageJobs.push({folder:folder,subfolder:'swatch',index:oi,label:o.label,url:o.image_url});
        }
        if(o.preview_image){
          // Inline dataURL: decode directly, don't proxy-fetch
          if(o.preview_image.startsWith('data:')){
            var m=o.preview_image.match(/^data:([^;]+);base64,(.+)$/);
            if(m){
              var ext=m[1]==='image/jpeg'?'jpg':m[1]==='image/webp'?'webp':'png';
              var bin=atob(m[2]);var arr=new Uint8Array(bin.length);
              for(var j=0;j<bin.length;j++)arr[j]=bin.charCodeAt(j);
              var fn=String(oi+1).padStart(2,'0')+'_'+_custAmzSafeName(o.label)+'.'+ext;
              zip.folder('previews/'+folder).file(fn,arr);
            }
          }else{
            imageJobs.push({folder:folder,subfolder:'preview',index:oi,label:o.label,url:o.preview_image});
          }
        }
      });
    });
    if(!imageJobs.length){
      zip.generateAsync({type:'blob'}).then(function(blob){
        _custAmzTriggerDownload(blob,base+'_bundle.zip');
        if(status)status.innerHTML='<span style="color:#6ee7b7">Bundle ready (JSON + CSV + README · no images to fetch)</span>';
      });
      return;
    }
    var done=0,added=0;
    imageJobs.forEach(function(job){
      fetch(B+'/api/proxy_image?url='+encodeURIComponent(job.url))
        .then(function(r){return r.json()}).then(function(d){
          done++;
          if(d&&d.ok&&d.dataUrl){
            var m=d.dataUrl.match(/^data:([^;]+);base64,(.+)$/);
            if(m){
              var ext=m[1]==='image/jpeg'?'jpg':m[1]==='image/webp'?'webp':'png';
              var bin=atob(m[2]);var arr=new Uint8Array(bin.length);
              for(var j=0;j<bin.length;j++)arr[j]=bin.charCodeAt(j);
              var fn=String(job.index+1).padStart(2,'0')+'_'+_custAmzSafeName(job.label)+'.'+ext;
              var folderName=(job.subfolder==='preview'?'previews/':'images/')+job.folder;
              zip.folder(folderName).file(fn,arr);
              added++;
            }
          }
          if(status)status.innerHTML='<span style="color:#fbbf24">Fetching images... '+done+'/'+imageJobs.length+'</span>';
          if(done>=imageJobs.length){
            zip.generateAsync({type:'blob'}).then(function(blob){
              _custAmzTriggerDownload(blob,base+'_bundle.zip');
              if(status)status.innerHTML='<span style="color:#6ee7b7">Bundle ready: '+form.fields.length+' fields · '+added+'/'+imageJobs.length+' images</span>';
            });
          }
        }).catch(function(){
          done++;
          if(done>=imageJobs.length){
            zip.generateAsync({type:'blob'}).then(function(blob){
              _custAmzTriggerDownload(blob,base+'_bundle.zip');
              if(status)status.innerHTML='<span style="color:#fbbf24">Bundle ready: '+added+'/'+imageJobs.length+' images (some failed)</span>';
            });
          }
        });
    });
  }
}

function custAmzPreviewForm(){
  var form=custAmzBuildForm();
  if(!form){alert('No scraped data — run Scrape first.');return}
  var existing=document.getElementById('custAmzFormPreviewModal');
  if(existing)existing.remove();

  var body='';
  body+='<div style="padding:14px 18px;border-bottom:1px solid #334155;display:flex;justify-content:space-between;align-items:flex-start;gap:12px">'
    +'<div style="min-width:0;flex:1">'
      +'<div style="font-size:13px;font-weight:700;color:#f1f5f9;margin-bottom:3px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap" title="'+_escapeAttr(form.meta.title)+'">'+_escapeHtml(form.meta.title||'(untitled)')+'</div>'
      +'<div style="font-size:10px;color:#94a3b8;font-family:\'Fira Code\',monospace">ASIN <span style="color:#fbbf24">'+_escapeHtml(form.meta.asin||'—')+'</span> · '+form.fields.length+' fields · '+form.meta.total_options+' options</div>'
    +'</div>'
    +'<button onclick="document.getElementById(\'custAmzFormPreviewModal\').remove()" title="Close" style="background:transparent;color:#94a3b8;border:1px solid #334155;width:28px;height:28px;border-radius:5px;font-size:14px;cursor:pointer;transition:.2s;line-height:1" onmouseover="this.style.color=\'#ef4444\';this.style.borderColor=\'#ef4444\'" onmouseout="this.style.color=\'#94a3b8\';this.style.borderColor=\'#334155\'">✕</button>'
    +'</div>';

  body+='<div style="padding:14px 18px;max-height:calc(85vh - 130px);overflow-y:auto">';
  form.fields.forEach(function(f,i){
    var TYPE_BADGE={
      'image_swatch':{c:'#a78bfa',t:'Image picker'},
      'text_swatch':{c:'#06b6d4',t:'Text picker'},
      'dropdown':{c:'#3b82f6',t:'Dropdown'},
      'text_input':{c:'#F59E0B',t:'Text input'},
      'photo_upload':{c:'#ec4899',t:'Photo upload'}
    }[f.field_type]||{c:'#64748b',t:f.field_type};
    body+='<div style="background:#1e293b;border:1px solid #334155;border-radius:6px;padding:11px 13px;margin-bottom:10px">'
      +'<div style="display:flex;align-items:center;gap:8px;margin-bottom:8px;flex-wrap:wrap">'
        +'<span style="font-size:9px;color:#64748b;font-family:\'Fira Code\',monospace;font-weight:700">#'+String(i+1).padStart(2,'0')+'</span>'
        +'<span style="font-size:12px;font-weight:700;color:#f1f5f9;letter-spacing:.2px">'+_escapeHtml(f.label)+'</span>'
        +'<span style="background:'+TYPE_BADGE.c+'25;color:'+TYPE_BADGE.c+';font-size:9px;font-weight:700;padding:2px 7px;border-radius:3px;text-transform:uppercase;letter-spacing:.4px">'+TYPE_BADGE.t+'</span>'
        +(f.required
          ?'<span style="background:#ef444425;color:#ef4444;font-size:9px;font-weight:700;padding:2px 7px;border-radius:3px;text-transform:uppercase;letter-spacing:.4px">Required</span>'
          :'<span style="background:#64748b25;color:#94a3b8;font-size:9px;font-weight:600;padding:2px 7px;border-radius:3px;text-transform:uppercase;letter-spacing:.4px">Optional</span>')
        +(f.option_count?'<span style="font-size:10px;color:#64748b;font-family:\'Fira Code\',monospace;margin-left:auto">'+f.option_count+' options</span>':'')
      +'</div>';
    if(f.kind==='file'){
      var up=f.upload||{};
      body+='<div style="display:flex;flex-direction:column;gap:8px;background:#0f172a;border:1px dashed #ec489960;border-radius:5px;padding:14px 11px;align-items:center">'
        +'<div style="display:flex;align-items:center;gap:8px;color:#ec4899">'
          +'<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="1.5"/><polyline points="21 15 16 10 5 21"/></svg>'
          +'<span style="font-size:11px;font-weight:700;letter-spacing:.3px">Click or drag '+(up.multiple?'photos':'a photo')+' here</span>'
        +'</div>'
        +'<div style="display:flex;gap:14px;flex-wrap:wrap;font-size:9px;color:#94a3b8;font-family:\'Fira Code\',monospace;justify-content:center">'
          +(up.required?'<span style="color:#ef4444">REQUIRED</span>':'')
          +'<span>accepts <span style="color:#22c55e">'+_escapeHtml(up.accept||'image/*')+'</span></span>'
          +(up.multiple?'<span style="color:#06b6d4">MULTIPLE</span>':'<span>single file</span>')
          +(up.max_size?'<span>max <span style="color:#22c55e">'+_escapeHtml(up.max_size)+'</span></span>':'')
        +'</div>'
        +(up.helper_text?'<div style="font-size:10px;color:#64748b;font-style:italic;text-align:center">'+_escapeHtml(up.helper_text)+'</div>':'')
      +'</div>';
    }else if(f.kind==='text'){
      var inp=f.input||{};
      body+='<div style="display:flex;flex-direction:column;gap:6px;background:#0f172a;border:1px dashed #334155;border-radius:5px;padding:9px 11px">'
        +(inp.multiline
          ?'<textarea readonly placeholder="'+_escapeAttr(inp.placeholder||'')+'" style="background:transparent;color:#fbbf24;border:none;outline:none;font-family:\'Fira Code\',monospace;font-size:11px;min-height:50px;resize:vertical;width:100%"></textarea>'
          :'<input readonly type="text" placeholder="'+_escapeAttr(inp.placeholder||'')+'" style="background:transparent;color:#fbbf24;border:none;outline:none;font-family:\'Fira Code\',monospace;font-size:11px;width:100%">')
        +'<div style="display:flex;gap:14px;flex-wrap:wrap;font-size:9px;color:#94a3b8;font-family:\'Fira Code\',monospace">'
          +(inp.required?'<span style="color:#ef4444">REQUIRED</span>':'')
          +(inp.multiline?'<span style="color:#06b6d4">MULTILINE</span>':'')
          +(inp.max_length?'<span>max <span style="color:#22c55e">'+_escapeHtml(inp.max_length)+'</span> chars</span>':'')
          +(inp.min_length?'<span>min <span style="color:#22c55e">'+_escapeHtml(inp.min_length)+'</span></span>':'')
          +(inp.default_value?'<span>default <span style="color:#a78bfa">"'+_escapeHtml(inp.default_value)+'"</span></span>':'')
        +'</div>'
        +(inp.helper_text?'<div style="font-size:10px;color:#64748b;font-style:italic">'+_escapeHtml(inp.helper_text)+'</div>':'')
      +'</div>';
    }else if(f.field_type==='image_swatch'){
      body+='<div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(110px,1fr));gap:7px">';
      (f.options||[]).forEach(function(o){
        body+='<div style="background:#0f172a;border:1px solid #334155;border-radius:5px;overflow:hidden;transition:.2s;cursor:default" onmouseover="this.style.borderColor=\'#a78bfa\'" onmouseout="this.style.borderColor=\'#334155\'">'
          +(o.image_url?'<img src="'+_escapeAttr(o.image_url)+'" referrerpolicy="no-referrer" style="width:100%;aspect-ratio:1;object-fit:cover;display:block" onerror="this.style.opacity=0.2">':'<div style="aspect-ratio:1;display:flex;align-items:center;justify-content:center;color:#475569;font-size:10px">no img</div>')
          +'<div style="padding:4px 6px;font-size:9px;color:#e2e8f0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis" title="'+_escapeAttr(o.label)+'">'+_escapeHtml(o.label)+(o.price_modifier?' <span style="color:#22c55e">'+_escapeHtml(o.price_modifier)+'</span>':'')+(o.out_of_stock?' <span style="color:#ef4444">OOS</span>':'')+'</div>'
        +'</div>';
      });
      body+='</div>';
    }else{
      // text_swatch or dropdown
      var hasPrevMod=(f.options||[]).some(function(o){return o.preview_image});
      if(hasPrevMod){
        body+='<div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(110px,1fr));gap:7px">';
        (f.options||[]).forEach(function(o){
          var p=o.price_modifier?'<span style="color:#22c55e;font-weight:700;font-size:9px;margin-left:auto">'+_escapeHtml(o.price_modifier)+'</span>':'';
          body+='<div style="background:#0f172a;border:1px solid #334155;border-radius:5px;overflow:hidden;transition:.2s" onmouseover="this.style.borderColor=\'#06b6d4\'" onmouseout="this.style.borderColor=\'#334155\'">'
            +(o.preview_image?'<img src="'+_escapeAttr(o.preview_image)+'" referrerpolicy="no-referrer" style="width:100%;aspect-ratio:1;object-fit:contain;background:#fff;display:block" onerror="this.style.display=\'none\'">':'<div style="aspect-ratio:1;display:flex;align-items:center;justify-content:center;color:#475569;font-size:10px">no preview</div>')
            +'<div style="padding:4px 6px;font-size:10px;color:#e2e8f0;font-family:\'Fira Code\',monospace;display:flex;align-items:center;gap:4px"><span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">'+_escapeHtml(o.label)+'</span>'+p+'</div>'
          +'</div>';
        });
        body+='</div>';
      }else{
        body+='<div style="display:flex;flex-wrap:wrap;gap:5px">';
        (f.options||[]).forEach(function(o){
          body+='<span style="background:#0f172a;color:#e2e8f0;padding:4px 9px;border-radius:4px;font-size:10px;font-family:\'Fira Code\',monospace;border:1px solid #334155;transition:.2s;cursor:default" onmouseover="this.style.borderColor=\'#3b82f6\';this.style.color=\'#3b82f6\'" onmouseout="this.style.borderColor=\'#334155\';this.style.color=\'#e2e8f0\'">'+_escapeHtml(o.label)+(o.price_modifier?' <span style="color:#22c55e">'+_escapeHtml(o.price_modifier)+'</span>':'')+(o.out_of_stock?' <span style="color:#ef4444">·OOS</span>':'')+'</span>';
        });
        body+='</div>';
      }
    }
    body+='</div>';
  });
  body+='</div>';

  body+='<div style="padding:12px 18px;border-top:1px solid #334155;display:flex;gap:8px;justify-content:flex-end;background:#0f172a">'
    +'<button onclick="custAmzExportForm(\'json\')" style="background:#6366f1;color:#fff;border:none;padding:7px 14px;border-radius:5px;font-size:11px;font-weight:700;cursor:pointer;transition:.2s;font-family:\'Fira Sans\',sans-serif" onmouseover="this.style.boxShadow=\'0 0 12px #6366f1aa\'" onmouseout="this.style.boxShadow=\'\'">Download JSON</button>'
    +'<button onclick="custAmzExportForm(\'csv\')" style="background:#3b82f6;color:#fff;border:none;padding:7px 14px;border-radius:5px;font-size:11px;font-weight:700;cursor:pointer;transition:.2s;font-family:\'Fira Sans\',sans-serif" onmouseover="this.style.boxShadow=\'0 0 12px #3b82f6aa\'" onmouseout="this.style.boxShadow=\'\'">Download CSV</button>'
    +'<button onclick="custAmzExportForm(\'bundle\')" style="background:#F59E0B;color:#0f172a;border:none;padding:7px 14px;border-radius:5px;font-size:11px;font-weight:700;cursor:pointer;transition:.2s;font-family:\'Fira Sans\',sans-serif" onmouseover="this.style.boxShadow=\'0 0 12px #F59E0Baa\'" onmouseout="this.style.boxShadow=\'\'">Download Bundle (ZIP)</button>'
    +'<button onclick="document.getElementById(\'custAmzFormPreviewModal\').remove()" style="background:transparent;color:#94a3b8;border:1px solid #334155;padding:7px 14px;border-radius:5px;font-size:11px;font-weight:600;cursor:pointer;transition:.2s;font-family:\'Fira Sans\',sans-serif" onmouseover="this.style.color=\'#f1f5f9\';this.style.borderColor=\'#475569\'" onmouseout="this.style.color=\'#94a3b8\';this.style.borderColor=\'#334155\'">Close</button>'
    +'</div>';

  var modal=document.createElement('div');
  modal.id='custAmzFormPreviewModal';
  modal.style.cssText='position:fixed;inset:0;background:rgba(0,0,0,0.78);backdrop-filter:blur(6px);z-index:9999;display:flex;align-items:center;justify-content:center;animation:fadeIn .15s ease-out';
  modal.onclick=function(e){if(e.target===modal)modal.remove()};
  modal.innerHTML='<div style="background:#0f172a;border:1px solid #334155;border-radius:10px;width:min(880px,94vw);max-height:90vh;display:flex;flex-direction:column;box-shadow:0 20px 60px rgba(0,0,0,0.5);font-family:\'Fira Sans\',sans-serif">'+body+'</div>';
  document.body.appendChild(modal);
  // Esc to close
  var onKey=function(e){if(e.key==='Escape'){modal.remove();document.removeEventListener('keydown',onKey)}};
  document.addEventListener('keydown',onKey);
}

function custAmzBulkAction(kind){
  var checks=Array.from(document.querySelectorAll('.custAmzChk:checked'));
  if(!checks.length){alert('Select at least one image first.');return}
  var status=document.getElementById('custAmzStatus');
  if(kind==='refs'){
    status.innerHTML='<span style="color:#fbbf24">Adding '+checks.length+' images as references...</span>';
    var done=0;
    checks.forEach(function(c){
      fetch(B+'/api/proxy_image?url='+encodeURIComponent(c.dataset.img))
        .then(function(r){return r.json()}).then(function(d){
          done++;
          if(d.ok)_custImgRefs.push(d.dataUrl);
          if(done>=checks.length){
            custImgRenderRefs();
            status.innerHTML='<span style="color:#6ee7b7">Added '+_custImgRefs.length+' total references</span>';
          }
        });
    });
  }else if(kind==='download'){
    if(typeof JSZip==='undefined'){alert('JSZip not loaded. Reload the page.');return}
    status.innerHTML='<span style="color:#fbbf24">Downloading '+checks.length+' images...</span>';
    var zip=new JSZip();
    var done=0,added=0;
    checks.forEach(function(c,i){
      fetch(B+'/api/proxy_image?url='+encodeURIComponent(c.dataset.img))
        .then(function(r){return r.json()}).then(function(d){
          done++;
          if(d.ok){
            var m=d.dataUrl.match(/^data:([^;]+);base64,(.+)$/);
            if(m){
              var ext=m[1]==='image/jpeg'?'jpg':m[1]==='image/webp'?'webp':'png';
              var safe=(c.dataset.label||'img_'+i).replace(/[^a-zA-Z0-9_-]/g,'_').substring(0,60);
              var bin=atob(m[2]);var arr=new Uint8Array(bin.length);
              for(var j=0;j<bin.length;j++)arr[j]=bin.charCodeAt(j);
              zip.file(safe+'_'+i+'.'+ext,arr);
              added++;
            }
          }
          if(done>=checks.length){
            if(!added){status.innerHTML='<span style="color:#fca5a5">Nothing to download</span>';return}
            zip.generateAsync({type:'blob'}).then(function(blob){
              var a=document.createElement('a');
              a.href=URL.createObjectURL(blob);
              a.download='amazon_customize_'+new Date().toISOString().slice(0,10)+'.zip';
              a.click();URL.revokeObjectURL(a.href);
              status.innerHTML='<span style="color:#6ee7b7">Downloaded '+added+' images</span>';
            });
          }
        });
    });
  }
}

// ============ ULTRA IMAGE (Flow automation tab) ============
var _ultraProductImgs=[]; // [{name,dataUrl}]
var _ultraListingImgs=[]; // [{name,dataUrl}]
var _ultraJobs=[];        // [{id,product,listing,profile,status,result,error,started_at}]

function ultraOnFiles(ev,kind){
  var files=Array.from(ev.target.files||[]);
  if(!files.length)return;
  files.forEach(function(f){
    if(!/^image\//.test(f.type))return;
    var fr=new FileReader();
    fr.onload=function(){
      var entry={name:f.name,dataUrl:fr.result};
      (kind==='product'?_ultraProductImgs:_ultraListingImgs).push(entry);
      ultraRender();
    };
    fr.readAsDataURL(f);
  });
  ev.target.value=''; // allow re-selecting the same file
}

function ultraRemoveImg(kind,idx){
  (kind==='product'?_ultraProductImgs:_ultraListingImgs).splice(idx,1);
  ultraRender();
}

function ultraRender(){
  var pCount=_ultraProductImgs.length, lCount=_ultraListingImgs.length;
  document.getElementById('ultraProductCount').textContent=pCount;
  document.getElementById('ultraListingCount').textContent=lCount;
  document.getElementById('ultraPairCount').textContent=pCount*lCount;
  var tile=function(arr,kind){
    return arr.map(function(it,i){
      var color=kind==='product'?'#a78bfa':'#06b6d4';
      return '<div style="position:relative;background:#1e293b;border:1px solid #334155;border-radius:5px;overflow:hidden;aspect-ratio:1;transition:.2s" onmouseover="this.style.borderColor=\''+color+'\'" onmouseout="this.style.borderColor=\'#334155\'">'
        +'<img src="'+_escapeAttr(it.dataUrl)+'" style="width:100%;height:100%;object-fit:cover;display:block">'
        +'<button onclick="ultraRemoveImg(\''+kind+'\','+i+')" title="Remove" style="position:absolute;top:2px;right:2px;background:rgba(239,68,68,0.9);color:#fff;border:none;width:18px;height:18px;border-radius:3px;cursor:pointer;font-size:12px;line-height:1;font-weight:700">×</button>'
        +'<div style="position:absolute;bottom:0;left:0;right:0;background:linear-gradient(transparent,rgba(0,0,0,0.8));color:#fff;font-size:8px;padding:6px 4px 2px;font-family:\'Fira Code\',monospace;text-align:center;overflow:hidden;text-overflow:ellipsis;white-space:nowrap" title="'+_escapeAttr(it.name)+'">'+_escapeHtml(it.name)+'</div>'
      +'</div>';
    }).join('');
  };
  document.getElementById('ultraProductGrid').innerHTML=tile(_ultraProductImgs,'product');
  document.getElementById('ultraListingGrid').innerHTML=tile(_ultraListingImgs,'listing');
}

function ultraClearAll(){
  if(!confirm('Xóa tất cả ảnh product + listing?'))return;
  _ultraProductImgs=[];_ultraListingImgs=[];
  ultraRender();
}

function ultraRefreshPool(){
  var el=document.getElementById('ultraPoolStatus');
  el.innerHTML='<div style="color:#64748b;font-size:10px;padding:6px 10px">Loading...</div>';
  fetch(B+'/api/flow/profiles')
    .then(function(r){return r.json()})
    .then(function(d){
      if(!d.ok){el.innerHTML='<div style="color:#fca5a5;font-size:10px;padding:6px 10px">'+(d.error||'Failed')+'</div>';return}
      var profiles=d.profiles||[];
      if(!profiles.length){el.innerHTML='<div style="color:#fbbf24;font-size:10px;padding:6px 10px">No profiles configured — check flow_profiles.json</div>';return}
      el.innerHTML=profiles.map(function(p){
        var status=p.status||'unknown';
        var color={idle:'#22c55e',busy:'#fbbf24',stale:'#ef4444',unknown:'#64748b'}[status]||'#64748b';
        var bgc={idle:'#22c55e15',busy:'#fbbf2415',stale:'#ef444415',unknown:'#64748b15'}[status]||'#64748b15';
        var dot='<span style="display:inline-block;width:8px;height:8px;border-radius:50%;background:'+color+';box-shadow:0 0 6px '+color+'80;margin-right:6px"></span>';
        var detail=p.current_job?' · job <span style="font-family:\'Fira Code\',monospace">'+p.current_job.substring(0,8)+'</span>':'';
        return '<div style="background:'+bgc+';border:1px solid '+color+'40;color:'+color+';padding:6px 12px;border-radius:6px;font-size:10px;font-weight:600">'+dot+(p.label||p.name)+' <span style="color:#94a3b8;font-weight:400;text-transform:uppercase">'+status+'</span>'+detail+'</div>';
      }).join('');
    })
    .catch(function(e){
      el.innerHTML='<div style="color:#fca5a5;font-size:10px;padding:6px 10px">Network: '+(e.message||e)+' — server may not have /api/flow/profiles yet</div>';
    });
}

function ultraStartBatch(){
  if(!_ultraProductImgs.length){alert('Upload ít nhất 1 ảnh sản phẩm trước.');return}
  if(!_ultraListingImgs.length){alert('Upload ít nhất 1 ảnh listing trước.');return}
  var pCount=_ultraProductImgs.length, lCount=_ultraListingImgs.length;
  var pairCount=pCount*lCount;
  if(!confirm('Tạo 1 batch: 1 dự án Flow mới, upload '+pCount+' ảnh sản phẩm + '+lCount+' ảnh listing, chạy '+pairCount+' lần generate. Tiếp tục?'))return;
  var btn=document.getElementById('ultraStartBtn');
  btn.disabled=true;btn.style.opacity='0.6';btn.textContent='Submitting...';
  // ONE batch job — server spawns ONE worker which uses ONE profile to do
  // all generations inside a single Flow project.
  fetch(B+'/api/flow/jobs',{
    method:'POST',
    headers:{'Content-Type':'application/json'},
    body:JSON.stringify({
      prompt:'Thay sản phẩm ở ảnh 1 vào sản phẩm ở ảnh 2',
      products:_ultraProductImgs.map(function(p){return {name:p.name,data:p.dataUrl}}),
      listings:_ultraListingImgs.map(function(l){return {name:l.name,data:l.dataUrl}})
    })
  }).then(function(r){return r.json()}).then(function(d){
    btn.disabled=false;btn.style.opacity='1';btn.textContent='Start Batch';
    if(d.ok){
      _ultraJobs.push({
        id:d.job_id,
        product_count:pCount,
        listing_count:lCount,
        pair_count:pairCount,
        status:'queued',
        started_at:Date.now()
      });
    }else{
      _ultraJobs.push({
        id:'err-'+Date.now()+'-'+Math.random().toString(36).slice(2,6),
        product_count:pCount,
        listing_count:lCount,
        pair_count:pairCount,
        status:'error',
        error:d.error||'Submit failed',
        started_at:Date.now()
      });
    }
    ultraRenderJobs();
    if(!_ultraPollTimer)_ultraPollTimer=setInterval(ultraPollJobs,3000);
  }).catch(function(e){
    btn.disabled=false;btn.style.opacity='1';btn.textContent='Start Batch';
    _ultraJobs.push({
      id:'err-'+Date.now()+'-'+Math.random().toString(36).slice(2,6),
      product_count:pCount,
      listing_count:lCount,
      pair_count:pairCount,
      status:'error',
      error:'Network: '+(e.message||e),
      started_at:Date.now()
    });
    ultraRenderJobs();
  });
}

var _ultraPollTimer=null;
function ultraPollJobs(){
  var pending=_ultraJobs.filter(function(j){return j.status==='queued'||j.status==='running'});
  if(!pending.length){clearInterval(_ultraPollTimer);_ultraPollTimer=null;return}
  Promise.all(pending.map(function(j){
    return fetch(B+'/api/flow/jobs/'+j.id)
      .then(function(r){return r.json()})
      .then(function(d){
        if(d.ok){
          j.status=d.status||j.status;
          j.profile=d.profile||j.profile;
          j.step=d.step||j.step;
          j.current_pair=d.current_pair||j.current_pair;
          j.error=d.error||j.error;
        }
      })
      .catch(function(){});
  })).then(ultraRenderJobs);
}

function ultraRenderJobs(){
  var el=document.getElementById('ultraJobList');
  var summ=document.getElementById('ultraQueueSummary');
  var st={queued:0,running:0,done:0,error:0};
  _ultraJobs.forEach(function(j){st[j.status]=(st[j.status]||0)+1});
  summ.textContent=_ultraJobs.length+' batch'+(_ultraJobs.length>1?'es':'')+' · '+st.queued+' queued · '+st.running+' running · '+st.done+' done'+(st.error?' · '+st.error+' error':'');
  if(!_ultraJobs.length){el.innerHTML='<div style="color:#64748b;font-size:10px;padding:24px 20px;text-align:center">Chưa có batch nào. Upload ảnh + click Start Batch.</div>';return}
  var STATUS_STYLE={
    queued:{c:'#94a3b8',bg:'#64748b15',t:'Queued'},
    running:{c:'#fbbf24',bg:'#fbbf2415',t:'Running'},
    done:{c:'#22c55e',bg:'#22c55e15',t:'Done'},
    error:{c:'#ef4444',bg:'#ef444415',t:'Error'}
  };
  el.innerHTML='<div style="display:flex;flex-direction:column;gap:6px">'+_ultraJobs.map(function(j,i){
    var s=STATUS_STYLE[j.status]||STATUS_STYLE.queued;
    var elapsed=((Date.now()-(j.started_at||Date.now()))/1000).toFixed(0);
    // Step label shows current sub-step like "generate 2/5"
    var stepLabel=j.step||'';
    var current=j.current_pair||0, total=j.pair_count||0;
    var progressText=(current>0&&total>0)?(current+'/'+total):'';
    return '<div style="background:#1e293b;border:1px solid #334155;border-radius:6px;padding:9px 12px;display:flex;align-items:center;gap:10px;font-size:10px;flex-wrap:wrap">'
      +'<span style="font-family:\'Fira Code\',monospace;color:#64748b;font-weight:700">#'+String(i+1).padStart(3,'0')+'</span>'
      +'<span style="background:'+s.bg+';color:'+s.c+';padding:2px 8px;border-radius:3px;font-weight:700;text-transform:uppercase;letter-spacing:.4px;font-size:9px">'+s.t+'</span>'
      +'<span style="font-family:\'Fira Code\',monospace;font-size:10px">'
        +'<span style="color:#a78bfa">'+(j.product_count||0)+' product</span>'
        +'<span style="color:#64748b"> × </span>'
        +'<span style="color:#06b6d4">'+(j.listing_count||0)+' listing</span>'
        +'<span style="color:#64748b"> = </span>'
        +'<span style="color:#22c55e">'+(j.pair_count||0)+' pairs</span>'
      +'</span>'
      +(j.profile?'<span style="color:#fbbf24;font-family:\'Fira Code\',monospace;font-size:9px">'+_escapeHtml(j.profile)+'</span>':'')
      +(stepLabel?'<span style="color:#94a3b8;font-family:\'Fira Code\',monospace;font-size:9px">'+_escapeHtml(stepLabel)+'</span>':'')
      +(progressText?'<span style="color:#22c55e;font-family:\'Fira Code\',monospace;font-weight:700">'+progressText+'</span>':'')
      +'<span style="color:#64748b;font-family:\'Fira Code\',monospace;font-size:9px;margin-left:auto">'+elapsed+'s</span>'
      +(j.error?'<span style="color:#ef4444;font-size:9px;max-width:240px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap" title="'+_escapeAttr(j.error)+'">'+_escapeHtml(j.error.substring(0,80))+'</span>':'')
      +(j.status==='done'?'<span style="color:#22c55e;font-size:9px">✓ ready in Flow</span>':'')
    +'</div>';
  }).join('')+'</div>';
}

// Auto-load profile pool when Ultra tab is opened
(function(){
  document.querySelectorAll('.tab-btn').forEach(function(b){
    if(b.dataset.t==='ultra'){
      b.addEventListener('click',function(){
        setTimeout(ultraRefreshPool,100);
      });
    }
  });
})();

// ============ BULK FILE TAB (Amazon Listing Flat File filler) ============
var _bfWorkbook=null;      // SheetJS workbook
var _bfFileName='';
var _bfSheetName='';
var _bfHeaderRow=3;
var _bfHeaders=[];         // detected headers (array of strings)
var _bfFixed={};           // {header: value} — fixed fields applied to every row
var _bfRows=[];            // [{header: value}, ...] — per-product variable data

function _bfEsc(s){return String(s==null?'':s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&#39;')}

function bfOnUpload(ev){
  var f=ev.target.files&&ev.target.files[0];
  if(!f)return;
  if(typeof XLSX==='undefined'){alert('SheetJS chua load xong, thu lai sau 1-2 giay');return}
  _bfFileName=f.name;
  var r=new FileReader();
  r.onload=function(e){
    try{
      _bfWorkbook=XLSX.read(e.target.result,{type:'array'});
      var sel=document.getElementById('bfSheetSel');sel.innerHTML='';
      _bfWorkbook.SheetNames.forEach(function(n){
        var o=document.createElement('option');o.value=n;o.textContent=n;sel.appendChild(o);
      });
      // Default sheet: prefer "Template", "TT", "Data" — else first
      var pref=_bfWorkbook.SheetNames.find(function(n){return /template|^tt$|^data$/i.test(n)})||_bfWorkbook.SheetNames[0];
      sel.value=pref;_bfSheetName=pref;
      document.getElementById('bfSettings').style.display='flex';
      document.getElementById('bfFileInfo').style.display='block';
      document.getElementById('bfFileInfo').innerHTML='<span style="color:#22c55e">✓</span> Loaded <b>'+_bfEsc(f.name)+'</b> · '+_bfWorkbook.SheetNames.length+' sheets';
      bfReparse();
    }catch(err){
      alert('Loi parse xlsx: '+err.message);
      console.error(err);
    }
  };
  r.readAsArrayBuffer(f);
}

function bfReparse(){
  if(!_bfWorkbook)return;
  _bfSheetName=document.getElementById('bfSheetSel').value;
  _bfHeaderRow=parseInt(document.getElementById('bfHeaderRow').value)||3;
  var sh=_bfWorkbook.Sheets[_bfSheetName];
  if(!sh){alert('Sheet not found: '+_bfSheetName);return}
  var rows=XLSX.utils.sheet_to_json(sh,{header:1,defval:'',blankrows:true});
  if(rows.length<_bfHeaderRow){alert('Header row '+_bfHeaderRow+' vuot qua so dong cua sheet ('+rows.length+'). Chinh "Header row" lai.');return}
  var hdr=(rows[_bfHeaderRow-1]||[]).map(function(h){return (h==null?'':String(h)).trim()});
  while(hdr.length&&!hdr[hdr.length-1])hdr.pop();
  _bfHeaders=hdr;
  _bfFixed={};_bfRows=[];
  document.getElementById('bfDetected').textContent=_bfHeaders.length+' fields detected · row '+_bfHeaderRow;
  document.getElementById('bfWorkArea').style.display='grid';
  document.getElementById('bfGenerate').style.display='block';
  document.getElementById('bfGenStatus').innerHTML='';
  bfRender();
}

function bfRender(){
  // Fixed list
  var lf=document.getElementById('bfFixedList');
  var filterEl=document.getElementById('bfFixedFilter');
  var filter=(filterEl&&filterEl.value||'').toLowerCase();
  var html='';
  _bfHeaders.forEach(function(h,i){
    if(!h)return;
    if(filter&&h.toLowerCase().indexOf(filter)<0)return;
    var checked=Object.prototype.hasOwnProperty.call(_bfFixed,h);
    var val=checked?_bfFixed[h]:'';
    var hEsc=_bfEsc(h);
    html+='<div class="bf-fixed-row">'
      +'<input type="checkbox" id="bff_'+i+'" '+(checked?'checked':'')+' data-h="'+hEsc+'" onchange="bfToggleFixed(this.dataset.h,this.checked)">'
      +'<label for="bff_'+i+'" title="'+hEsc+'">'+hEsc+'</label>'
      +'<input type="text" data-h="'+hEsc+'" value="'+_bfEsc(val)+'" '+(checked?'':'disabled')+' oninput="_bfFixed[this.dataset.h]=this.value" placeholder="value...">'
      +'</div>';
  });
  if(!html)html='<div style="color:#64748b;font-size:11px;padding:14px;text-align:center;font-family:Fira Sans,sans-serif">Khong field nao match filter.</div>';
  lf.innerHTML=html;

  // Per-product table — show only fields NOT marked fixed
  var variableHeaders=_bfHeaders.filter(function(h){return h&&!Object.prototype.hasOwnProperty.call(_bfFixed,h)});
  var t=document.getElementById('bfTable');
  if(!variableHeaders.length){
    t.innerHTML='<thead></thead><tbody><tr><td style="padding:20px;text-align:center;color:#64748b;font-family:Fira Sans,sans-serif;font-size:11px">Tat ca fields da duoc tick fixed. Bo tick mot vai field de them per-product data.</td></tr></tbody>';
  }else{
    var ths='<th style="width:36px;text-align:center">#</th>'+variableHeaders.map(function(h){return '<th title="'+_bfEsc(h)+'">'+_bfEsc(h)+'</th>'}).join('')+'<th style="width:36px"></th>';
    var trs=_bfRows.map(function(rowData,rIdx){
      var tds=variableHeaders.map(function(h){
        var v=rowData[h]==null?'':rowData[h];
        return '<td><input type="text" value="'+_bfEsc(v)+'" data-r="'+rIdx+'" data-h="'+_bfEsc(h)+'" oninput="_bfRows[+this.dataset.r][this.dataset.h]=this.value"></td>';
      }).join('');
      return '<tr><td style="color:#64748b;font-family:Fira Code,monospace;text-align:center;font-size:10px;padding:4px">'+(rIdx+1)+'</td>'+tds+'<td style="text-align:center"><button onclick="bfDelRow('+rIdx+')" title="Remove row" style="background:transparent;border:none;color:#ef4444;cursor:pointer;font-size:14px;padding:2px 6px;transition:all .2s ease-out" onmouseover="this.style.background=\'#ef444420\'" onmouseout="this.style.background=\'transparent\'">×</button></td></tr>';
    }).join('');
    if(!trs)trs='<tr><td colspan="'+(variableHeaders.length+2)+'" style="padding:20px;text-align:center;color:#64748b;font-family:Fira Sans,sans-serif;font-size:11px">Click "+ Add product" de them dong.</td></tr>';
    t.innerHTML='<thead><tr>'+ths+'</tr></thead><tbody>'+trs+'</tbody>';
  }
  document.getElementById('bfRowCount').textContent=_bfRows.length+' product'+(_bfRows.length===1?'':'s');
}

function bfToggleFixed(h,checked){
  if(checked){_bfFixed[h]='';}else{delete _bfFixed[h];}
  bfRender();
}
function bfUncheckAllFixed(){_bfFixed={};bfRender()}
function bfAddRow(){_bfRows.push({});bfRender()}
function bfAddRows(n){for(var i=0;i<n;i++)_bfRows.push({});bfRender()}
function bfDelRow(i){_bfRows.splice(i,1);bfRender()}
function bfClearRows(){
  if(_bfRows.length&&!confirm('Clear all '+_bfRows.length+' product rows?'))return;
  _bfRows=[];bfRender();
}

function bfGenerate(){
  var stat=document.getElementById('bfGenStatus');
  if(!_bfWorkbook){stat.innerHTML='<span style="color:#ef4444">Chua upload template.</span>';return}
  if(!_bfRows.length){stat.innerHTML='<span style="color:#ef4444">Chua co product row nao. Click "+ Add product" truoc.</span>';return}
  if(typeof XLSX==='undefined'){stat.innerHTML='<span style="color:#ef4444">SheetJS chua load.</span>';return}
  try{
    var origSh=_bfWorkbook.Sheets[_bfSheetName];
    var origRows=XLSX.utils.sheet_to_json(origSh,{header:1,defval:'',blankrows:true});
    var topRows=origRows.slice(0,_bfHeaderRow); // pre-header + header row preserved verbatim
    var dataRows=_bfRows.map(function(rowData){
      return _bfHeaders.map(function(h){
        if(Object.prototype.hasOwnProperty.call(_bfFixed,h))return _bfFixed[h];
        var v=rowData[h];
        return v==null?'':v;
      });
    });
    // Pad rows to same width as widest top row to preserve column alignment
    var maxCols=Math.max(_bfHeaders.length,topRows.reduce(function(m,r){return Math.max(m,(r||[]).length)},0));
    var combined=topRows.map(function(r){r=r||[];while(r.length<maxCols)r.push('');return r})
      .concat(dataRows.map(function(r){while(r.length<maxCols)r.push('');return r}));
    var newSh=XLSX.utils.aoa_to_sheet(combined);
    // Preserve column widths if originals have them
    if(origSh['!cols'])newSh['!cols']=origSh['!cols'];
    if(origSh['!merges'])newSh['!merges']=origSh['!merges'];
    // Rebuild workbook: replace target sheet, keep others as-is
    var wb=XLSX.utils.book_new();
    _bfWorkbook.SheetNames.forEach(function(name){
      var s=(name===_bfSheetName)?newSh:_bfWorkbook.Sheets[name];
      XLSX.utils.book_append_sheet(wb,s,name);
    });
    var outName=document.getElementById('bfOutName').value.trim()||'bulkfile_filled.xlsx';
    if(!/\.xlsx$/i.test(outName))outName+='.xlsx';
    XLSX.writeFile(wb,outName);
    stat.innerHTML='<span style="color:#22c55e">✓ Generated <b>'+_bfEsc(outName)+'</b> · '+_bfRows.length+' product rows · '+Object.keys(_bfFixed).length+' fixed fields</span>';
  }catch(err){
    console.error(err);
    stat.innerHTML='<span style="color:#ef4444">Loi generate: '+_bfEsc(err.message)+'</span>';
  }
}

// Dropzone drag-drop
(function(){
  var dz=document.getElementById('bfDropzone');
  if(!dz)return;
  ['dragenter','dragover'].forEach(function(ev){dz.addEventListener(ev,function(e){e.preventDefault();e.stopPropagation();dz.style.borderColor='#fbbf24';dz.style.background='#fbbf2420'})});
  ['dragleave','drop'].forEach(function(ev){dz.addEventListener(ev,function(e){e.preventDefault();e.stopPropagation();dz.style.borderColor='#475569';dz.style.background='#1e293b40'})});
  dz.addEventListener('drop',function(e){
    var f=e.dataTransfer&&e.dataTransfer.files&&e.dataTransfer.files[0];
    if(!f)return;
    var inp=document.getElementById('bfFile');
    var dt=new DataTransfer();dt.items.add(f);inp.files=dt.files;
    bfOnUpload({target:inp});
  });
})();

// INIT
// Listing Images is the default tab → eagerly load its config so API key fields populate on first paint
try{loadImageConfig()}catch(e){}
try{renderApiUsage()}catch(e){}
