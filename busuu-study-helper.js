// Busuu B2 Study Helper — ตัวช่วยติว (ไม่ตอบแทน ไม่กดส่ง ไม่เลื่อนข้อเอง)
// วิธีใช้:
//   1. เปิดหน้าบทเรียน Busuu > กด F12 > แท็บ Console
//   2. ถ้า Chrome/Edge เตือนว่า "Don't paste code..." ให้พิมพ์เองด้วยมือว่า  allow pasting  แล้วกด Enter
//      (Firefox จะให้พิมพ์  allow pasting  เหมือนกัน) — ทำครั้งเดียวต่อเบราว์เซอร์
//   3. วางโค้ดทั้งหมดนี้ > Enter
(function () {
    'use strict';

    // ---------- ล้างของเก่าถ้าเคยรัน ----------
    document.getElementById('b2-study-panel')?.remove();
    if (window.b2AutoLoop) clearInterval(window.b2AutoLoop);
    window.b2Observer?.disconnect();

    // ใส่ Gemini API key ตรงนี้ได้เลย (เว้นว่าง = ระบบจะถามครั้งแรกแล้วจำไว้ในเบราว์เซอร์)
    // ⚠️ ถ้าใส่ key ตรงนี้ อย่าส่งไฟล์นี้ให้คนอื่น
    const API_KEY = '';

    const KEY_STORE = 'b2StudyHelperGeminiKey';
    const MODELS = ['gemini-flash-lite-latest', 'gemini-flash-latest'];
    let cooldownUntil = 0;
    let busy = false;

    // ---------- API key: ถามครั้งเดียว เก็บในเบราว์เซอร์นี้ ไม่เขียนลงโค้ด ----------
    function getApiKey(forceAsk = false) {
        // ลำดับ: key ที่เปลี่ยนผ่านปุ่ม (localStorage) > API_KEY ในโค้ด > ถามผู้ใช้
        let key = forceAsk ? '' : (localStorage.getItem(KEY_STORE) || API_KEY.trim());
        if (!key) {
            key = (prompt('ใส่ Gemini API key (เก็บไว้ในเบราว์เซอร์นี้เท่านั้น):') || '').trim();
            if (key) localStorage.setItem(KEY_STORE, key);
        }
        return key;
    }

    // ---------- UI ----------
    const panel = document.createElement('div');
    panel.id = 'b2-study-panel';
    panel.style.cssText = `
        position:fixed; bottom:20px; right:20px; width:380px; z-index:99999;
        background:#0f172a; color:#f8fafc; padding:14px; border-radius:12px;
        border:1px solid #38bdf8; box-shadow:0 10px 35px rgba(0,0,0,.6);
        font:13px system-ui,sans-serif;`;
    const btn = (id, bg, label) =>
        `<button id="${id}" style="flex:1;background:${bg};color:#fff;border:none;padding:8px;border-radius:6px;cursor:pointer;font-weight:bold;font-size:12.5px;">${label}</button>`;
    panel.innerHTML = `
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;border-bottom:1px solid #1e293b;padding-bottom:8px;">
            <span style="font-weight:bold;color:#38bdf8;font-size:15px;">🎓 Busuu B2 Study Helper</span>
            <div>
                <button id="sh-min" style="background:none;border:none;color:#94a3b8;cursor:pointer;margin-right:8px;">ย่อ/ขยาย</button>
                <button id="sh-close" style="background:none;border:none;color:#ef4444;cursor:pointer;font-weight:bold;">✖</button>
            </div>
        </div>
        <div id="sh-body">
            <div style="display:flex;gap:6px;margin-bottom:6px;">
                ${btn('sh-hint', '#2563eb', '💡 คำใบ้ (ไม่เฉลย)')}
                ${btn('sh-explain', '#7c3aed', '📖 อธิบายหลังตอบ')}
            </div>
            <div style="display:flex;gap:6px;margin-bottom:8px;">
                ${btn('sh-check', '#059669', '✍️ ตรวจที่ฉันเขียน')}
                ${btn('sh-speak', '#d97706', '🔊 อ่านออกเสียง')}
            </div>
            <textarea id="sh-text" rows="2" placeholder="พิมพ์/วางประโยคที่อยากให้ตรวจหรืออ่านออกเสียง (เว้นว่าง = ใช้ข้อความในช่องตอบบนเว็บ หรือข้อความที่ไฮไลต์)"
                style="width:100%;box-sizing:border-box;background:#1e293b;color:#e2e8f0;border:1px solid #475569;border-radius:6px;padding:8px;margin-bottom:8px;font-size:12.5px;"></textarea>
            <div id="sh-status" style="color:#94a3b8;font-size:12px;margin-bottom:6px;">พร้อมใช้งาน — ทำข้อเองก่อน แล้วค่อยขอคำใบ้หรือคำอธิบาย</div>
            <div id="sh-out" style="display:none;background:#1e293b;padding:8px;border-radius:6px;max-height:220px;overflow-y:auto;line-height:1.5;border-left:3px solid #38bdf8;font-size:12.5px;white-space:pre-wrap;"></div>
            <div style="text-align:right;margin-top:6px;">
                <button id="sh-key" style="background:none;border:none;color:#64748b;cursor:pointer;font-size:11px;text-decoration:underline;">เปลี่ยน API key</button>
            </div>
        </div>`;
    document.body.appendChild(panel);

    const $ = (id) => document.getElementById(id);
    const out = $('sh-out');
    const setStatus = (msg, color = '#94a3b8') => { $('sh-status').textContent = msg; $('sh-status').style.color = color; };
    // ใช้ textContent เสมอ — ไม่เอาข้อความจาก AI ไปใส่ innerHTML
    const show = (text) => { out.style.display = 'block'; out.textContent = text; };

    $('sh-min').onclick = () => { const b = $('sh-body'); b.style.display = b.style.display === 'none' ? 'block' : 'none'; };
    $('sh-close').onclick = () => { speechSynthesis.cancel(); panel.remove(); };
    $('sh-key').onclick = () => { if (getApiKey(true)) setStatus('บันทึก API key ใหม่แล้ว', '#34d399'); };

    // ---------- อ่านหน้าจอ (อ่านอย่างเดียว ไม่คลิก ไม่พิมพ์ลงเว็บ) ----------
    function grabScreenText() {
        const root = document.querySelector('main') || document.body;
        const clone = root.cloneNode(true);
        clone.querySelector('#b2-study-panel')?.remove();
        clone.querySelectorAll('header, nav, script, style, svg').forEach((el) => el.remove());
        const lines = (clone.innerText || '').split('\n').map((l) => l.trim()).filter((l) => l.length > 1);
        return [...new Set(lines)].join('\n').slice(0, 3500);
    }

    function grabUserInput() {
        const typed = $('sh-text').value.trim();
        if (typed) return typed;
        const sel = String(window.getSelection() || '').trim();
        if (sel) return sel;
        const field = Array.from(document.querySelectorAll('textarea, input[type="text"], [contenteditable="true"]'))
            .find((el) => !panel.contains(el) && el.offsetParent !== null);
        if (!field) return '';
        return (field.isContentEditable ? field.innerText : field.value).trim();
    }

    // ---------- เรียก Gemini ----------
    async function callGemini(promptText) {
        if (Date.now() < cooldownUntil) {
            setStatus(`🛑 โควตาเต็ม รออีก ${Math.ceil((cooldownUntil - Date.now()) / 1000)} วินาที`, '#f87171');
            return null;
        }
        const key = getApiKey();
        if (!key) { setStatus('ยังไม่ได้ใส่ API key', '#f87171'); return null; }

        for (const model of MODELS) {
            try {
                const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json', 'X-goog-api-key': key },
                    body: JSON.stringify({
                        contents: [{ parts: [{ text: promptText }] }],
                        generationConfig: { temperature: 0.3 }
                    })
                });
                if (res.status === 503 || (res.status === 429 && model !== MODELS[MODELS.length - 1])) continue;
                if (res.status === 429) { cooldownUntil = Date.now() + 40000; setStatus('🛑 ติดโควตา (429) พัก 40 วินาที', '#f87171'); return null; }
                if (res.status === 400 || res.status === 401 || res.status === 403) {
                    setStatus(`❌ API key ใช้ไม่ได้ (${res.status}) — กด "เปลี่ยน API key"`, '#ef4444'); return null;
                }
                if (!res.ok) { setStatus(`❌ API Error (${res.status})`, '#ef4444'); return null; }
                const data = await res.json();
                const text = data.candidates?.[0]?.content?.parts?.map((p) => p.text || '').join('').trim();
                if (text) return text;
            } catch (e) {
                setStatus('⚠️ เชื่อมต่อไม่ได้: ' + e.message, '#ef4444');
            }
        }
        setStatus('❌ ไม่ได้คำตอบจากโมเดล ลองใหม่อีกครั้ง', '#ef4444');
        return null;
    }

    async function run(label, buildPrompt) {
        if (busy) return;
        busy = true;
        setStatus(`⏳ ${label}...`, '#38bdf8');
        try {
            const promptText = buildPrompt();
            if (!promptText) return;
            const answer = await callGemini(promptText);
            if (answer) { show(answer); setStatus(`✅ ${label} เสร็จแล้ว`, '#34d399'); }
        } finally {
            busy = false;
        }
    }

    const TUTOR_RULES = `คุณเป็นติวเตอร์ภาษาอังกฤษระดับ B2 ที่อธิบายเป็นภาษาไทย กระชับ ไม่เกิน 8 บรรทัด ตอบเป็นข้อความธรรมดา ไม่ใช้ markdown`;

    // 💡 คำใบ้: ห้ามบอกคำตอบ
    $('sh-hint').onclick = () => run('ขอคำใบ้', () => `${TUTOR_RULES}
นี่คือข้อความบนหน้าจอแบบฝึกหัด:
"""
${grabScreenText()}
"""
ให้ "คำใบ้" เท่านั้น ห้ามบอกคำตอบ ห้ามบอกว่าตัวเลือกไหนถูก และห้ามเรียงประโยคให้:
- บอกว่าข้อนี้ทดสอบไวยากรณ์/คำศัพท์เรื่องอะไร
- อธิบายกฎที่เกี่ยวข้องพร้อมตัวอย่างประโยคอื่นที่ไม่ใช่คำตอบของข้อนี้
- ตั้งคำถามนำ 1 ข้อให้ผู้เรียนคิดต่อเอง`);

    // 📖 อธิบายหลังตอบ: ใช้ตอนที่ Busuu แสดงผลถูก/ผิดแล้ว
    $('sh-explain').onclick = () => run('อธิบายคำตอบ', () => `${TUTOR_RULES}
ผู้เรียนตอบข้อนี้ไปแล้ว และหน้าจอน่าจะแสดงผลตรวจของ Busuu อยู่:
"""
${grabScreenText()}
"""
อธิบายว่าทำไมคำตอบที่ถูกจึงถูก และถ้ามีคำตอบที่ผิด ผิดเพราะอะไร
ปิดท้ายด้วยตัวอย่างประโยคใหม่ 2 ประโยคที่ใช้หลักเดียวกัน เพื่อให้จำได้
ถ้าหน้าจอยังไม่แสดงผลตรวจ ให้บอกว่า "ลองตอบเองก่อน แล้วกดปุ่มนี้อีกครั้ง" และไม่ต้องเฉลย`);

    // ✍️ ตรวจสิ่งที่ผู้เรียนเขียนเอง: ให้ feedback ไม่เขียนใหม่ทั้งหมด ไม่กรอกลงเว็บ
    $('sh-check').onclick = () => run('ตรวจประโยค', () => {
        const mine = grabUserInput();
        if (!mine) { setStatus('ยังไม่มีข้อความให้ตรวจ — พิมพ์คำตอบของคุณก่อน', '#fbbf24'); return null; }
        return `${TUTOR_RULES}
บริบทของแบบฝึกหัด:
"""
${grabScreenText().slice(0, 1500)}
"""
ข้อความที่ผู้เรียนเขียนเอง:
"""
${mine}
"""
ตรวจข้อความนี้:
1. ชี้จุดผิดไวยากรณ์/คำศัพท์/การสะกด ทีละจุด พร้อมเหตุผล
2. บอกวิธีแก้เฉพาะจุดนั้น ไม่ต้องเขียนคำตอบใหม่ทั้งย่อหน้า
3. ให้คะแนนความเป็นธรรมชาติ 1-5 และเคล็ดลับ 1 ข้อเพื่อให้ฟังเป็นระดับ B2 มากขึ้น
ถ้าไม่มีจุดผิด ให้ชมสั้นๆ และเสนอคำศัพท์ระดับ B2 ที่ใช้แทนได้ 1-2 คำ`;
    });

    // 🔊 อ่านออกเสียง (ฝึกฟัง/ออกเสียง)
    $('sh-speak').onclick = () => {
        const text = grabUserInput();
        if (!text) { setStatus('ไฮไลต์ข้อความบนเว็บ หรือพิมพ์ในกล่องก่อน', '#fbbf24'); return; }
        speechSynthesis.cancel();
        const u = new SpeechSynthesisUtterance(text);
        u.lang = 'en-US';
        u.rate = 0.9;
        speechSynthesis.speak(u);
        setStatus('🔊 กำลังอ่าน...', '#34d399');
    };
})();
