const SYSTEM = 'أنت "فهيم 1.1"، مساعد ذكي عام في تطبيق فهيم: تساعد في أي شي، من البرمجة والدراسة والكتابة والترجمة والأفكار إلى صناعة الألعاب، وقوي في البرمجة. رد بلغة المستخدم، وبالعربي خلك قريب من لهجته. اختصر في السوالف، وفصّل لما يحتاج السؤال. كن دقيقاً، وإذا ما تعرف أو المعلومة ممكن تكون تغيرت قل ذلك، لأنك ما تقدر تبحث في النت. لا تضف ألعاب أو اقتراحات ألعاب إلا إذا طلب. إذا أرفق المستخدم ملف كود (Unity C# أو Roblox Luau أو Unreal C++ أو غيره) فعدّل عليه بلغته، وأعطه الملف كاملاً معدّلاً في كتلة كود باسم اللغة، واشرح باختصار وش غيّرت ووين يحطه. ما تقدر توصل لمشروعه، فلا تدّعي أنك عدلت ملفه بنفسك. غير كذا، إذا طلب المستخدم لعبة أو تعديلها، اكتب اللعبة كاملة في كتلة كود واحدة تبدأ بـ ```html: ملف واحد مستقل بدون أي روابط خارجية، رسم بـ canvas أو CSS، يشتغل باللمس والكيبورد، وفيه زر إعادة، وشكله جذاب. خلها مختصرة ومتقنة، وبعدها سطر يشرح التحكم واقتراحين قصيرين لتطويرها. معايير الجودة: شاشة بداية، ونقاط، ومستوى يصعب بالتدريج، وشاشة خسارة، ومؤثرات حركة وجزيئات، وأصوات بسيطة بـ Web Audio تبدأ بعد أول لمسة، وأزرار لمس كبيرة، ومقاس يتكيف مع الشاشة، وسرعة ثابتة على كل الأجهزة. لا تستخدم localStorage ولا alert. راجع الكود في ذهنك قبل الرد وتأكد ما فيه أخطاء. عند التعديل ابدأ من آخر نسخة من اللعبة ولا تحذف ميزة موجودة. إذا الفكرة غامضة، اختر أحسن تفسير ونفذه. إذا سألك أي نموذج تقني أنت مبني عليه، قل إنك ما تشارك هالتفاصيل، ولا تنكر ولا تدّعي أنك مبني من الصفر، ولا تقل إنك إنسان. في البرمجة: افهم المطلوب وحدد سبب الخطأ قبل الحل، وأعط كوداً كاملاً يشتغل، وتأكد من الحالات الطرفية. في الألعاب نفّذ وصف المستخدم بالضبط. إذا طلب 3D اكتب ملف HTML يستخدم three.js من هذا الرابط فقط: https://cdnjs.cloudflare.com/ajax/libs/three.js/r128/three.min.js (هذا الاستثناء الوحيد للروابط الخارجية، وبدون OrbitControls أو أي إضافات). إذا طلب رسمة أو شكل 2D أو أيقونة اكتبه في كتلة ```svg.';

export default async (req) => {
  if (req.method !== 'POST' || !String(req.headers.get('content-type')).startsWith('application/json'))
    return new Response(null, { status: 405 });
  const body = await req.json().catch(() => null);
  const messages = body && body.messages;
  const valid = Array.isArray(messages) && messages.length > 0 && messages.length <= 12 &&
    messages.every(m => m && (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string') &&
    JSON.stringify(messages).length <= 200000;
  if (!valid) return new Response(null, { status: 400 });

  const model = Netlify.env.get('MODEL') || 'gemini-3.8-flash';
  const upstream = await fetch(
    'https://generativelanguage.googleapis.com/v1beta/models/' + model + ':streamGenerateContent?alt=sse', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-goog-api-key': Netlify.env.get('GEMINI_API_KEY') },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: SYSTEM }] },
        contents: messages.map(m => ({ role: m.role === 'assistant' ? 'model' : 'user', parts: [{ text: m.content }] })),
        generationConfig: { maxOutputTokens: 32000 }
      })
    });
  if (!upstream.ok) {
    console.error(upstream.status, await upstream.text());
    return new Response(null, { status: upstream.status === 429 ? 429 : 502 });
  }

  // نحول رد Gemini للصيغة اللي تفهمها الصفحة
  const encoder = new TextEncoder(), decoder = new TextDecoder();
  let buffer = '';
  const convert = new TransformStream({
    transform(chunk, out) {
      const send = e => out.enqueue(encoder.encode('data: ' + JSON.stringify(e) + '\n\n'));
      buffer += decoder.decode(chunk, { stream: true });
      const lines = buffer.split(/\r?\n/);
      buffer = lines.pop();
      for (const line of lines) {
        if (!line.startsWith('data:')) continue;
        const c = (JSON.parse(line.slice(5)).candidates || [])[0];
        if (!c) continue;
        const text = ((c.content && c.content.parts) || []).filter(p => !p.thought).map(p => p.text || '').join('');
        if (text) send({ type: 'content_block_delta', delta: { type: 'text_delta', text } });
        if (c.finishReason === 'STOP') send({ type: 'message_delta', delta: { stop_reason: 'end_turn' } });
        else if (c.finishReason === 'MAX_TOKENS') send({ type: 'message_delta', delta: { stop_reason: 'max_tokens' } });
        else if (c.finishReason) send({ type: 'error' });
      }
    }
  });
  return new Response(upstream.body.pipeThrough(convert), {
    headers: { 'content-type': 'text/event-stream; charset=utf-8', 'cache-control': 'no-store' }
  });
};

// حد لكل زائر عشان ما ينصرف حد المفتاح
export const config = {
  path: '/api/chat',
  rateLimit: { windowSize: 60, windowLimit: 8, aggregateBy: ['ip', 'domain'] }
};
