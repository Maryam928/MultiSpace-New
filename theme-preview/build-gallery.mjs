// THEME PREVIEW ONLY — writes theme-preview/index.html (before/after gallery + design notes).
//   node theme-preview/build-gallery.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { THEMES } from './palette.mjs';

const DIR = path.dirname(fileURLToPath(import.meta.url));
const palette = JSON.parse(fs.readFileSync(path.join(DIR, 'palette.json'), 'utf8'));
const shots = JSON.parse(fs.readFileSync(path.join(DIR, 'shots', 'shots.json'), 'utf8'));
const PAGES = [];
for (const s of Object.values(shots)) if (!PAGES.find((p) => p.key === s.page)) PAGES.push({ key: s.page, label: s.label });
const ok = new Set(Object.keys(shots));

const CHECK_AR = {
  'light: white text on button': 'فاتح: كتابة بيضا على الزرار',
  'light: link text on white': 'فاتح: لون الروابط على الأبيض',
  'light: brand-700 text on tint': 'فاتح: كتابة غامقة على خلفية ملونة خفيفة',
  'light: accent mark vs white (non-text ≥3)': 'فاتح: اللون الفاتح نفسه كعلامة على الأبيض',
  'dark: dark text on accent button': 'داكن: كتابة غامقة على الزرار الملون',
  'dark: accent text on card': 'داكن: كتابة ملونة على الكروت',
  'dark: accent text on page': 'داكن: كتابة ملونة على الخلفية',
  'body text on light page': 'الكلام العادي على خلفية الفاتح',
};
const sw = (c) => `<span class="sw" style="background:${c}"></span><code>${c}</code>`;
const rows = palette.map((p) => `<tr>
  <td><b>${p.ar}</b></td><td>${sw(p.brief)}</td><td>${sw(p.accent)}${p.accent.toLowerCase() !== p.brief.toLowerCase() ? ' <small class="chg">اتعدل</small>' : ''}</td>
  <td>${sw(p.light.fill)}</td><td>${sw(p.dark.fill)} <small>كتابة ${sw(p.dark.onFill)}</small></td>
  <td>${sw(p.dark.bg)} ${sw(p.dark.card)}</td></tr>`).join('');
const checks = palette.map((p) => `<details><summary><b>${p.ar}</b> — ${Object.values(p.checks).filter((v, i) => v >= (Object.keys(p.checks)[i].includes('≥3') ? 3 : 4.5)).length} من ${Object.keys(p.checks).length} ناجح</summary><ul>${Object.entries(p.checks).map(([k, v]) => {
  const need = k.includes('≥3') ? 3 : 4.5; return `<li class="${v >= need ? 'pass' : 'fail'}">${v >= need ? '✔' : '✘'} ${CHECK_AR[k]}: <b>${v.toFixed(2)}</b> (المطلوب ${need})</li>`; }).join('')}</ul></details>`).join('');

const data = { themes: THEMES.map((t) => ({ id: t.id, ar: t.ar })), pages: PAGES, ok: [...ok] };
const html = `<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>معاينة ألوان الثيمات — قبل وبعد</title>
<style>
:root{--bg:#f6f6f8;--card:#fff;--ink:#1d1b22;--mut:#6b6873;--line:#e3e2e8;--acc:#5b45c9}
*{box-sizing:border-box}body{margin:0;font-family:"IBM Plex Sans Arabic","Segoe UI",Tahoma,sans-serif;background:var(--bg);color:var(--ink);line-height:1.6}
header{background:#17151d;color:#fff;padding:28px 32px}header h1{margin:0 0 6px;font-size:26px}header p{margin:0;color:#c9c6d3}
.warn{display:inline-block;margin-top:12px;background:#3a2e0d;color:#ffd98a;border-radius:8px;padding:6px 12px;font-size:14px}
nav.toc{position:sticky;top:0;z-index:5;background:#fff;border-bottom:1px solid var(--line);padding:10px 32px;display:flex;gap:18px;flex-wrap:wrap;font-size:14px}
nav.toc a{color:var(--acc);text-decoration:none;font-weight:600}
main{max-width:1500px;margin:0 auto;padding:24px 32px 80px}section{background:var(--card);border:1px solid var(--line);border-radius:12px;padding:22px 24px;margin-bottom:22px}
h2{margin:0 0 14px;font-size:20px}h3{margin:18px 0 8px;font-size:16px}
table{border-collapse:collapse;width:100%;font-size:14px}th,td{border-bottom:1px solid var(--line);padding:9px 8px;text-align:right;vertical-align:middle}th{color:var(--mut);font-weight:600}
.sw{display:inline-block;width:18px;height:18px;border-radius:5px;vertical-align:middle;margin-left:6px;border:1px solid rgb(0 0 0/.12)}code{font-size:12px;direction:ltr;unicode-bidi:isolate;color:var(--mut)}
.chg{background:#fff1d6;color:#8a5a00;border-radius:4px;padding:1px 6px}
.ctrl{display:flex;flex-wrap:wrap;gap:8px;margin-bottom:10px;align-items:center}.ctrl b{min-width:70px;color:var(--mut);font-weight:600;font-size:14px}
.ctrl button{border:1px solid var(--line);background:#fff;border-radius:8px;padding:6px 12px;font:inherit;font-size:14px;cursor:pointer}
.ctrl button.on{background:#17151d;color:#fff;border-color:#17151d}
.pair{display:grid;grid-template-columns:1fr 1fr;gap:14px}.pair figure{margin:0}.pair img{width:100%;border-radius:8px;border:1px solid var(--line);display:block;cursor:zoom-in}
figcaption{font-weight:700;margin-bottom:6px}figcaption.after{color:#1d7450}
.slider{position:relative;overflow:hidden;border-radius:8px;border:1px solid var(--line);user-select:none}.slider img{display:block;width:100%}
.slider .top{position:absolute;inset:0;overflow:hidden}.slider .top img{width:100%;height:100%;object-fit:cover;object-position:right top}
.slider .bar{position:absolute;top:0;bottom:0;width:3px;background:#fff;box-shadow:0 0 0 1px rgb(0 0 0/.3)}
.grid8{display:grid;grid-template-columns:repeat(4,1fr);gap:12px}.grid8 figure{margin:0}.grid8 img{width:100%;border-radius:6px;border:1px solid var(--line);cursor:zoom-in}.grid8 figcaption{font-size:13px}
.note{color:var(--mut);font-size:14px}ul{margin:6px 0;padding-inline-start:22px}li{margin:3px 0}
.pass{color:#1d6b45}.fail{color:#a2312b}details{margin:4px 0}summary{cursor:pointer}
.box{display:grid;grid-template-columns:1fr 1fr;gap:18px}.tag{display:inline-block;border-radius:6px;padding:1px 8px;font-size:13px;font-weight:600}
.done{background:#e3f6ea;color:#1d6b45}.todo{background:#fbe9e7;color:#a2312b}
#zoom{position:fixed;inset:0;background:rgb(0 0 0/.85);display:none;align-items:center;justify-content:center;z-index:20;cursor:zoom-out}#zoom img{max-width:96vw;max-height:94vh}
</style></head><body>
<header><h1>معاينة ألوان الثيمات الثمانية — قبل وبعد</h1>
<p>صور حقيقية من الموقع نفسه (نسخة التجربة المعزولة، بيانات وهمية)، بالعربي، فاتح وداكن. «قبل» = الموقع زي ما هو. «بعد» = نفس الصفحة بالألوان المقترحة متركبة فوقها في المتصفح بس.</p>
<span class="warn">معاينة بس — مفيش أي تغيير اتعمل في ملفات الموقع أو الثيمات أو قاعدة البيانات</span></header>
<nav class="toc"><a href="#gallery">المعرض</a><a href="#all">كل الثيمات في صفحة واحدة</a><a href="#colors">الألوان النهائية</a><a href="#strategy">طريقة استخدام اللون</a><a href="#a11y">فحص الوضوح</a><a href="#components">المكونات المتأثرة</a><a href="#files">الملفات اللي هتتعدل بعدين</a><a href="#risks">مشاكل محتملة</a><a href="#status">اللي اتعمل واللي لأ</a></nav>
<main>
<section id="gallery"><h2>المعرض: قبل وبعد</h2>
<div class="ctrl" id="cTheme"><b>الثيم</b></div>
<div class="ctrl" id="cMode"><b>الوضع</b></div>
<div class="ctrl" id="cPage"><b>الصفحة</b></div>
<div class="ctrl" id="cView"><b>العرض</b></div>
<div id="view"></div>
<p class="note">اضغط على أي صورة علشان تكبر. في عرض «سحب» حرّك الماوس فوق الصورة: يمين الخط = بعد، شماله = قبل.</p></section>

<section id="all"><h2>كل الثيمات لنفس الصفحة</h2>
<div class="ctrl" id="aPage"><b>الصفحة</b></div><div class="ctrl" id="aMode"><b>الوضع</b></div><div class="ctrl" id="aKind"><b>النسخة</b></div>
<div class="grid8" id="allView"></div></section>

<section id="colors"><h2>الألوان النهائية المقترحة</h2>
<table><thead><tr><th>الثيم</th><th>اللون في الطلب</th><th>اللون المميز النهائي</th><th>الزراير والروابط (فاتح)</th><th>الزراير (داكن)</th><th>خلفية وكروت الداكن</th></tr></thead><tbody>${rows}</tbody></table>
<p class="note">اتعدلت ٤ ألوان بسيط عن الطلب: البرقوقي (أهدى شوية علشان الكتابة الغامقة عليه تبقى أوضح)، البرجندي (فرق بسيط جدًا)، البترولي (أميل للأزرق علشان يبعد عن النعناعي)، النعناعي (أميل للأخضر علشان يبعد عن البترولي).</p></section>

<section id="strategy"><h2>طريقة استخدام اللون</h2>
<div class="box"><div><h3>الفاتح</h3><ul>
<li>الألوان الفاتحة اللي في الطلب <b>مينفعش</b> تبقى لون الزرار أو العلامة على خلفية بيضا — كلها أقل من نسبة الوضوح المطلوبة (من ١٫٧ لـ ٢٫٧ والمطلوب ٣ على الأقل).</li>
<li>علشان كده كل ثيم بقى له <b>درجتين من نفس اللون</b>: درجة غامقة للزراير والروابط والعلامات المهمة (كتابة بيضا عليها واضحة جدًا)، والدرجة الفاتحة المقترحة للخلفيات الخفيفة والرسوم البيانية والتظليل.</li>
<li>الخلفيات محايدة مع لمسة خفيفة جدًا من لون الثيم.</li></ul></div>
<div><h3>الداكن</h3><ul>
<li>هنا اللون الفاتح المقترح هو <b>نجم الشاشة</b>: الزراير الأساسية بيه، والكتابة عليها <b>غامقة</b> مش بيضا (أوضح بكتير).</li>
<li>كل ثيم ليه خلفية داكنة بلمسة من لونه (مش أسود صافي)، ودرجات مختلفة للخلفية والشريط الجانبي والكروت.</li>
<li>البانر الكبير في الرئيسية بقى أهدى في الداكن علشان ميبقاش منوّر زيادة.</li></ul></div></div>
<h3>اللون بيظهر فين</h3><ul>
<li>الزرار الأساسي، العنصر المختار في الشريط الجانبي (العلامة والشعار الصغير)، التبويبات المختارة، الفلاتر، شريط التقدم، الرسم البياني (العمود الحالي)، الأزرار الصغيرة المختارة، صورة الحساب، اختيار الثيم.</li>
<li>الألوان اللي ليها معنى (نجاح أخضر، تحذير أصفر، خطأ أحمر، معلومة أزرق) <b>متغيرتش</b> في أي ثيم.</li>
<li>ألوان المساحات (كل مساحة ولونها) متغيرتش.</li></ul>
<h3>شخصية كل ثيم</h3><ul>
<li><b>حلم اللافندر</b> بنفسجي مايل للأزرق، و<b>البرقوقي</b> بنفسجي مايل للوردي — مختلفين بوضوح.</li>
<li><b>أسود</b>: أسود وأبيض مع لمسة ذهبي شمبانيا (دافي وفخم). <b>أحادي اللون</b>: رمادي أزرق بارد مع فضي — عكس الأسود تمامًا.</li>
<li><b>فحمي نعناعي</b>: البانر والشريط الجانبي فحمي، والنعناعي لمسة بس — بدل ما كان كله أخضر.</li></ul></section>

<section id="a11y"><h2>فحص الوضوح (التباين)</h2><p class="note">المطلوب ٤٫٥ للكتابة و٣ للعلامات. البند الوحيد اللي بيفشل في كل الثيمات هو «اللون الفاتح نفسه كعلامة على الأبيض» — وده السبب إننا مش بنستخدمه كده في الفاتح.</p>${checks}</section>

<section id="components"><h2>المكونات المشتركة المتأثرة</h2><ul>
<li>الزرار الأساسي والزرار الهادي والزرار الصغير اللي بشعار بس.</li>
<li>الشريط الجانبي (العنصر المختار) والشريط اللي فوق.</li>
<li>صورة الحساب (كانت لونها ثابت بنفسجي→أزرق في كل الثيمات).</li>
<li>التبويبات وأزرار الاختيار المتجاورة.</li>
<li>كروت الأرقام وشريط التقدم والرسوم البيانية.</li>
<li>بانر الرئيسية.</li>
<li>نافذة اختيار الثيم (ألوان المربعات الصغيرة).</li>
<li>حلقة التركيز حوالين العناصر لما تتختار بلوحة المفاتيح.</li></ul></section>

<section id="files"><h2>الملفات اللي هتحتاج تتعدل لما توافق</h2>
<table><tbody>
<tr><td><code>src/styles/index.css</code></td><td>درجات ألوان كل ثيم في الفاتح والداكن، الخلفيات، البانر، الشريط الجانبي.</td></tr>
<tr><td><code>src/contexts/ThemeContext.jsx</code></td><td>لون كل ثيم اللي بيظهر في الاختيار (اللون الأساسي والخلفية).</td></tr>
<tr><td><code>src/components/layout/ThemeSelectorModal.jsx</code></td><td>المربعات الصغيرة في نافذة اختيار الثيم.</td></tr>
<tr><td><code>src/components/ui/Button.jsx</code></td><td>لون الكتابة على الزرار الأساسي يبقى حسب الوضع (أبيض في الفاتح، غامق في الداكن).</td></tr>
<tr><td><code>src/components/ui/Avatar.jsx</code></td><td>صورة الحساب تاخد لون الثيم.</td></tr>
<tr><td>حوالي ٣٠ ملف تاني</td><td>فيهم ٤١ مكان كاتب «كتابة بيضا» على خلفية بلون الثيم — لازم يتغيروا لنفس القاعدة (أهمهم: الشريط الجانبي، الشريط اللي فوق، الإشعارات، البحث، الملفات، المساعد، الجدولة).</td></tr>
<tr><td><code>src/features/scheduler/*</code> و <code>src/pages/SpaceExtrasPages.jsx</code></td><td>فيهم ألوان بنفسجي ثابتة مش بتتبع الثيم (محتاجين مراجعة: بعضها ألوان أنواع مواعيد ومقصود).</td></tr>
</tbody></table></section>

<section id="risks"><h2>مشاكل محتملة</h2><ul>
<li><b>الكتابة على الزراير في الداكن</b>: الاقتراح إنها تبقى غامقة. أي مكان نسيناه وفضل أبيض هيبقى صعب القراءة — علشان كده لازم نمر على الـ٤١ مكان كلهم.</li>
<li>في المعاينة القاعدة دي اتعملت بطريقة عامة؛ ممكن تلاقي مكان صغير أو اتنين في الصور الكتابة فيه لسه بيضا على لون فاتح — ده بالظبط اللي هيتصلح في التنفيذ.</li>
<li>الرسوم البيانية في صفحة «الموارد» و«الجدولة» فيها ألوان ثابتة جوه الرمز؛ مش هتتغير لوحدها.</li>
<li>الألوان القديمة المحفوظة عند المستخدمين (اللي اختاروا ثيم قبل كده) هتتنقل تلقائي لأن أسماء الثيمات نفسها مش هتتغير.</li>
<li>صفحة الهبوط بصورها الـ٣٢ هتحتاج تتصور تاني بعد التنفيذ.</li></ul></section>

<section id="status"><h2>اللي اتعمل واللي لأ</h2><ul>
<li><span class="tag done">اتعمل</span> صور قبل وبعد لـ${PAGES.length} صفحة وحالة × ٨ ثيمات × فاتح وداكن.</li>
<li><span class="tag done">اتعمل</span> حساب الألوان وفحص الوضوح.</li>
<li><span class="tag todo">متعملش</span> أي تعديل في ملفات الموقع أو الثيمات أو الإعدادات أو قاعدة البيانات.</li>
<li><span class="tag todo">متعملش</span> صفحات الموبايل (المعاينة على شاشة لابتوب بس).</li>
<li><span class="tag todo">متعملش</span> النسخة الإنجليزية من الصور (الألوان واحدة، الاتجاه بس اللي بيختلف).</li></ul>
<p class="note">كل ملفات المعاينة في فولدر <code>theme-preview</code> لوحدها، وممكن تتمسح كلها بأمان.</p></section>
</main>
<div id="zoom"><img></div>
<script>
const D=${JSON.stringify(data)};const ok=new Set(D.ok);
const st={theme:D.themes[0].id,mode:'light',page:D.pages[0].key,view:'side',aPage:D.pages[0].key,aMode:'light',aKind:'after'};
const src=(p,t,m,k)=>'shots/'+p+'__'+t+'__'+m+'__'+k+'.jpg';
function btns(id,items,key,cb){const el=document.getElementById(id);el.querySelectorAll('button').forEach(b=>b.remove());items.forEach(([v,l])=>{const b=document.createElement('button');b.textContent=l;if(st[key]===v)b.className='on';b.onclick=()=>{st[key]=v;cb()};el.appendChild(b)})}
function render(){
 btns('cTheme',D.themes.map(t=>[t.id,t.ar]),'theme',render);btns('cMode',[['light','فاتح'],['dark','داكن']],'mode',render);
 btns('cPage',D.pages.map(p=>[p.key,p.label]),'page',render);btns('cView',[['side','جنب بعض'],['slide','سحب']],'view',render);
 const k=st.page+'__'+st.theme+'__'+st.mode,v=document.getElementById('view');
 if(!ok.has(k)){v.innerHTML='<p class="note">الصورة دي مش موجودة.</p>';return}
 const b=src(st.page,st.theme,st.mode,'before'),a=src(st.page,st.theme,st.mode,'after');
 if(st.view==='side'){v.innerHTML='<div class="pair"><figure><figcaption>قبل (الحالي)</figcaption><img src="'+b+'"></figure><figure><figcaption class="after">بعد (المقترح)</figcaption><img src="'+a+'"></figure></div>'}
 else{v.innerHTML='<div class="slider"><img src="'+b+'"><div class="top"><img src="'+a+'"></div><div class="bar"></div></div>';const s=v.querySelector('.slider'),top=s.querySelector('.top'),bar=s.querySelector('.bar');
  const set=x=>{const r=s.getBoundingClientRect();const f=Math.min(1,Math.max(0,(r.right-x)/r.width));top.style.clipPath='inset(0 0 0 '+(100-f*100)+'%)';bar.style.right=(f*100)+'%'};set(s.getBoundingClientRect().left+s.getBoundingClientRect().width/2);s.onmousemove=e=>set(e.clientX)}
}
function renderAll(){
 btns('aPage',D.pages.map(p=>[p.key,p.label]),'aPage',renderAll);btns('aMode',[['light','فاتح'],['dark','داكن']],'aMode',renderAll);btns('aKind',[['after','بعد (المقترح)'],['before','قبل (الحالي)']],'aKind',renderAll);
 document.getElementById('allView').innerHTML=D.themes.map(t=>'<figure><figcaption>'+t.ar+'</figcaption><img loading="lazy" src="'+src(st.aPage,t.id,st.aMode,st.aKind)+'"></figure>').join('')}
render();renderAll();
const z=document.getElementById('zoom');document.addEventListener('click',e=>{if(e.target.tagName==='IMG'&&!e.target.closest('#zoom')&&!e.target.closest('.slider')){z.querySelector('img').src=e.target.src;z.style.display='flex'}else if(e.target.closest('#zoom'))z.style.display='none'});
</script></body></html>`;
fs.writeFileSync(path.join(DIR, 'index.html'), html);
console.log('gallery:', path.join(DIR, 'index.html'), PAGES.length, 'pages', ok.size, 'combos');
