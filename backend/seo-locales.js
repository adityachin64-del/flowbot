// ============================================================
// Localized, server-rendered SEO landing pages for FlowBot.
// Keep each language useful and natural; do not machine-mirror
// the English homepage word for word.
// ============================================================

const CANONICAL = "https://flochatbot.com";
const LANGUAGES = [
  { code: "en", label: "English", path: "/" },
  { code: "es", label: "Español", path: "/es/" },
  { code: "hi", label: "हिन्दी", path: "/hi/" },
  { code: "fr", label: "Français", path: "/fr/" },
];

const pages = [
  {
    lang: "es",
    path: "/es/",
    title: "Creador gratuito de chatbots para WhatsApp | FlowBot",
    desc: "Crea un chatbot para WhatsApp gratis con un editor visual sin código. Prueba los flujos, conecta Meta, Twilio, Green API o Whapi y exporta el código Node.js.",
    h1: "Crea tu chatbot de WhatsApp con un editor visual y sin programar",
    intro: "Diseña conversaciones arrastrando bloques a un lienzo, conecta cada paso y prueba el resultado en un simulador en vivo. Cuando esté listo, conecta tu proveedor de WhatsApp o exporta el proyecto como código Node.js.",
    sections: [
      ["Un creador visual para automatizar WhatsApp", [
        "FlowBot convierte la lógica de un chatbot en un diagrama fácil de revisar. Añade mensajes de bienvenida, menús, preguntas, condiciones, respuestas frecuentes y acciones sin tener que escribir código para cada paso.",
        "Puedes empezar con una plantilla o crear un flujo desde cero. El editor muestra cómo una respuesta lleva a la siguiente parte de la conversación, para que puedas ajustar la experiencia antes de publicarla."
      ]],
      ["Prueba cada conversación antes de publicarla", [
        "El simulador integrado te permite conversar con tu bot dentro del editor. Comprueba las opciones del menú, las respuestas alternativas y los datos que recoge el flujo antes de conectar un número real.",
        "Probar el recorrido completo ayuda a detectar instrucciones confusas, pasos innecesarios y situaciones en las que conviene ofrecer atención humana."
      ]],
      ["Conecta tu propio proveedor de WhatsApp", [
        "FlowBot admite Meta WhatsApp Cloud API, Twilio, Green API y Whapi.cloud. Puedes elegir el proveedor que ya utiliza tu negocio y configurar la conexión desde el flujo de trabajo.",
        "Las cuentas y los costes del proveedor de WhatsApp son independientes de FlowBot. Revisa las tarifas y las condiciones de tu proveedor antes de activar mensajes para clientes."
      ]],
      ["Automatiza tareas habituales de tu negocio", [
        "Un restaurante puede compartir el menú y recoger solicitudes de reserva. Una tienda puede mostrar productos y orientar al cliente durante un pedido. Un equipo de servicios puede recopilar los datos iniciales de una consulta y dirigirla a la persona adecuada.",
        "También puedes organizar preguntas frecuentes, informar sobre horarios, recoger solicitudes de cita y ofrecer una opción clara para hablar con una persona cuando la automatización no sea suficiente."
      ]],
      ["Mantén el control de tus flujos y de tu código", [
        "Las conversaciones siguen las conexiones que defines en el lienzo. La IA es opcional: puedes añadir pasos asistidos por IA cuando aporten valor, sin depender de que un modelo decida cada paso de un proceso importante.",
        "Los planes compatibles permiten exportar el proyecto generado como un paquete Node.js y Express. Así puedes conservar el código y continuar desarrollándolo en tu propia infraestructura."
      ]],
      ["Cómo empezar con FlowBot", [
        "Abre el creador, carga una plantilla o coloca tus primeros bloques. Conecta los pasos para definir el recorrido, prueba los casos habituales en el simulador y revisa las respuestas antes de publicar.",
        "Cuando el flujo esté listo, conecta el proveedor de WhatsApp que prefieras. También puedes utilizar el widget de chat para ofrecer una experiencia similar desde tu sitio web."
      ]]
    ],
    faqs: [
      ["¿FlowBot es gratis?", "Puedes empezar a crear y probar flujos con el plan gratuito. Los costes de mensajes y servicios del proveedor de WhatsApp se cobran por separado."],
      ["¿Necesito saber programar?", "No. El editor visual permite diseñar conversaciones conectando bloques. La exportación de código está disponible para quienes quieran personalizar o alojar su bot."],
      ["¿Qué proveedores de WhatsApp puedo conectar?", "FlowBot admite Meta WhatsApp Cloud API, Twilio, Green API y Whapi.cloud."],
      ["¿Puedo probar el bot antes de publicarlo?", "Sí. El simulador integrado permite recorrer el flujo y comprobar sus respuestas antes de activar la conexión con WhatsApp."]
    ],
    cta: "Empieza a crear tu chatbot",
    ctaText: "Abre el creador visual gratuito y prueba una conversación antes de conectar WhatsApp."
  },
  {
    lang: "hi",
    path: "/hi/",
    title: "मुफ़्त WhatsApp Chatbot Builder और Automation | FlowBot",
    desc: "बिना कोडिंग के visual builder से मुफ़्त WhatsApp chatbot बनाएँ। Live test करें, Meta, Twilio, Green API या Whapi जोड़ें और Node.js code export करें।",
    h1: "बिना कोडिंग के अपना WhatsApp chatbot बनाएँ",
    intro: "Drag-and-drop blocks से chatbot का flow तैयार करें, हर step को जोड़ें और live simulator में बातचीत को test करें। तैयार होने पर अपना WhatsApp provider connect करें या पूरा Node.js code export करें।",
    sections: [
      ["Visual flow builder से WhatsApp automation", [
        "FlowBot में chatbot की पूरी बातचीत एक visual canvas पर दिखाई देती है। Welcome message, menu, सवाल, conditions, FAQ replies और actions को blocks के रूप में जोड़ें। हर जवाब के बाद अगला step क्या होगा, यह आप खुद तय करते हैं।",
        "आप ready-made template से शुरुआत कर सकते हैं या अपना flow बना सकते हैं। बिना हर छोटी चीज़ के लिए code लिखे conversation को समझना और बदलना आसान रहता है।"
      ]],
      ["Launch से पहले chatbot को test करें", [
        "Built-in live simulator में अपने bot से बातचीत करके देखें। Menu options, अलग-अलग जवाब, गलत input और human handoff जैसे रास्तों को जाँचें। इससे WhatsApp number connect करने से पहले गलतियाँ पकड़ने में मदद मिलती है।",
        "सिर्फ happy path नहीं, बल्कि वे स्थितियाँ भी test करें जहाँ ग्राहक को सही विकल्प न मिले या उसे किसी इंसान की मदद चाहिए।"
      ]],
      ["अपना WhatsApp provider connect करें", [
        "FlowBot Meta WhatsApp Cloud API, Twilio, Green API और Whapi.cloud को support करता है। आप अपने business के लिए उपयुक्त provider चुनकर उसे workflow से connect कर सकते हैं।",
        "WhatsApp provider का account और message charges अलग होते हैं। Live customers को messages भेजने से पहले provider की pricing और policies ज़रूर जाँचें।"
      ]],
      ["छोटे और बड़े business के लिए उपयोग", [
        "Restaurant menu दिखा सकता है और booking details ले सकता है। Online store products दिखाकर order से जुड़े सवालों में मदद कर सकता है। Service business शुरुआती enquiry details लेकर उसे सही team member तक पहुँचा सकता है।",
        "आप FAQs का जवाब दे सकते हैं, business hours बता सकते हैं, appointment requests collect कर सकते हैं और ज़रूरत पड़ने पर customer को human support तक पहुँचा सकते हैं।"
      ]],
      ["अपने workflow और code पर नियंत्रण रखें", [
        "FlowBot में conversation आपके बनाए हुए flow के अनुसार चलती है। AI optional है; जहाँ उपयोगी हो वहीं AI step जोड़ें। ज़रूरी business process के हर निर्णय को AI पर छोड़ना आवश्यक नहीं है।",
        "Eligible plans में generated bot को Node.js और Express project के रूप में export किया जा सकता है। इससे आप code की copy अपने पास रखकर आगे customize या host कर सकते हैं।"
      ]],
      ["FlowBot के साथ शुरुआत कैसे करें", [
        "Builder खोलें, कोई template चुनें या canvas पर अपने blocks रखें। उन्हें जोड़कर conversation तैयार करें और simulator में अलग-अलग स्थितियों को test करें।",
        "Flow सही लगने पर अपना WhatsApp provider connect करें। चाहें तो इसी तरह का chat experience अपनी website पर widget के ज़रिए भी दे सकते हैं।"
      ]]
    ],
    faqs: [
      ["क्या FlowBot मुफ़्त है?", "आप free plan से chatbot flows बनाना और test करना शुरू कर सकते हैं। WhatsApp provider के message और service charges अलग होते हैं।"],
      ["क्या chatbot बनाने के लिए coding आनी चाहिए?", "नहीं। Visual editor में blocks जोड़कर और connect करके flow बनाया जा सकता है। Code export उन लोगों के लिए है जो bot को customize या खुद host करना चाहते हैं।"],
      ["कौन-से WhatsApp providers supported हैं?", "FlowBot Meta WhatsApp Cloud API, Twilio, Green API और Whapi.cloud को support करता है।"],
      ["क्या publish करने से पहले bot test कर सकते हैं?", "हाँ। Built-in simulator से आप WhatsApp connect करने से पहले conversation और उसके अलग-अलग रास्ते जाँच सकते हैं।"]
    ],
    cta: "अपना chatbot बनाना शुरू करें",
    ctaText: "Free visual builder खोलें और WhatsApp connect करने से पहले अपना flow test करें।"
  },
  {
    lang: "fr",
    path: "/fr/",
    title: "Créateur gratuit de chatbot WhatsApp sans code | FlowBot",
    desc: "Créez gratuitement un chatbot WhatsApp avec un éditeur visuel sans code. Testez vos scénarios, connectez Meta, Twilio, Green API ou Whapi et exportez le code Node.js.",
    h1: "Créez un chatbot WhatsApp avec un éditeur visuel, sans coder",
    intro: "Construisez vos conversations en glissant des blocs sur un canevas, reliez chaque étape et testez le résultat dans un simulateur en direct. Connectez ensuite votre fournisseur WhatsApp ou exportez votre projet Node.js.",
    sections: [
      ["Un éditeur visuel pour automatiser WhatsApp", [
        "FlowBot représente la logique de votre chatbot sous forme de diagramme. Ajoutez des messages de bienvenue, des menus, des questions, des conditions, des réponses aux FAQ et des actions sans programmer chaque étape.",
        "Commencez avec un modèle prêt à l'emploi ou créez votre propre parcours. Les connexions entre les blocs permettent de comprendre et de modifier facilement la suite de la conversation."
      ]],
      ["Testez le parcours avant sa mise en ligne", [
        "Le simulateur intégré vous permet de discuter avec votre bot directement dans l'éditeur. Vérifiez les choix de menu, les réponses alternatives, les saisies inattendues et les passages vers un conseiller.",
        "Testez aussi les situations où le client ne trouve pas la bonne option. Un chatbot utile doit proposer une solution de secours et un moyen clair de contacter une personne."
      ]],
      ["Connectez votre fournisseur WhatsApp", [
        "FlowBot prend en charge Meta WhatsApp Cloud API, Twilio, Green API et Whapi.cloud. Choisissez le fournisseur adapté à votre activité et reliez-le à votre scénario.",
        "Le compte et les frais de messagerie du fournisseur WhatsApp sont distincts de FlowBot. Consultez ses tarifs et ses règles avant d'envoyer des messages à vos clients."
      ]],
      ["Des automatisations adaptées à votre activité", [
        "Un restaurant peut présenter son menu et recueillir des demandes de réservation. Une boutique peut afficher ses produits et guider les clients dans leur commande. Une entreprise de services peut collecter les premières informations d'une demande puis la transmettre à la bonne personne.",
        "Vous pouvez également répondre aux questions fréquentes, communiquer vos horaires, recueillir des demandes de rendez-vous et prévoir une assistance humaine lorsque le scénario automatisé ne suffit pas."
      ]],
      ["Gardez la maîtrise de vos scénarios et de votre code", [
        "Les conversations suivent les connexions que vous définissez sur le canevas. L'IA reste facultative : ajoutez des étapes assistées par IA lorsqu'elles sont pertinentes, sans lui confier automatiquement chaque décision métier.",
        "Les offres compatibles permettent d'exporter le bot sous forme de projet Node.js et Express. Vous pouvez conserver le code, le personnaliser et l'héberger dans votre propre environnement."
      ]],
      ["Démarrer avec FlowBot", [
        "Ouvrez le créateur, choisissez un modèle ou placez vos premiers blocs. Reliez les étapes, puis utilisez le simulateur pour vérifier les principaux parcours et les réponses inattendues.",
        "Lorsque le scénario est prêt, connectez votre fournisseur WhatsApp. Vous pouvez aussi intégrer un widget de chat sur votre site web pour proposer une expérience similaire."
      ]]
    ],
    faqs: [
      ["FlowBot est-il gratuit ?", "Vous pouvez commencer à créer et tester des scénarios avec l'offre gratuite. Les frais de messagerie et de service du fournisseur WhatsApp sont facturés séparément."],
      ["Faut-il savoir programmer ?", "Non. L'éditeur visuel permet de créer des conversations en reliant des blocs. L'export du code est utile si vous souhaitez personnaliser ou héberger votre bot."],
      ["Quels fournisseurs WhatsApp sont compatibles ?", "FlowBot prend en charge Meta WhatsApp Cloud API, Twilio, Green API et Whapi.cloud."],
      ["Puis-je tester mon chatbot avant sa publication ?", "Oui. Le simulateur intégré permet de vérifier la conversation et ses différents parcours avant de connecter WhatsApp."]
    ],
    cta: "Créer mon chatbot",
    ctaText: "Ouvrez le créateur visuel gratuit et testez votre scénario avant de connecter WhatsApp."
  }
];

const esc = (value) => String(value).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

const alternateLinks = (currentPath) => LANGUAGES.map((language) =>
  `<link rel="alternate" hreflang="${language.code === "en" ? "en" : language.code}" href="${CANONICAL}${language.path}">`
).join("\n") + `\n<link rel="alternate" hreflang="x-default" href="${CANONICAL}/">`;

const languageLinks = (currentPath) => `
<nav class="locale-nav" aria-label="Language">
  <span>Language:</span>
  ${LANGUAGES.map((language) => `<a href="${language.path}" ${language.path === currentPath ? 'aria-current="page"' : ""}>${language.label}</a>`).join(" · ")}
</nav>`;

function renderPage(page) {
  const canonical = `${CANONICAL}${page.path}`;
  const sections = page.sections.map(([heading, paragraphs]) => `
    <section>
      <h2>${esc(heading)}</h2>
      ${paragraphs.map((paragraph) => `<p>${esc(paragraph)}</p>`).join("\n")}
    </section>`).join("\n");
  const faqs = page.faqs.map(([question, answer]) => `
    <details class="faq"><summary>${esc(question)}</summary><p>${esc(answer)}</p></details>`).join("\n");
  const faqSchema = {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    inLanguage: page.lang,
    mainEntity: page.faqs.map(([question, answer]) => ({
      "@type": "Question",
      name: question,
      acceptedAnswer: { "@type": "Answer", text: answer }
    }))
  };
  const webpageSchema = {
    "@context": "https://schema.org",
    "@type": "WebPage",
    name: page.title,
    description: page.desc,
    url: canonical,
    inLanguage: page.lang,
    isPartOf: { "@type": "WebSite", name: "FlowBot", url: `${CANONICAL}/` }
  };
  return `<!doctype html>
<html lang="${page.lang}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(page.title)}</title>
<meta name="description" content="${esc(page.desc)}">
<link rel="canonical" href="${canonical}">
<meta name="robots" content="index, follow">
<meta property="og:type" content="website">
<meta property="og:site_name" content="FlowBot">
<meta property="og:title" content="${esc(page.title)}">
<meta property="og:description" content="${esc(page.desc)}">
<meta property="og:url" content="${canonical}">
<meta property="og:locale" content="${page.lang === "es" ? "es_ES" : page.lang === "hi" ? "hi_IN" : "fr_FR"}">
<meta property="og:image" content="${CANONICAL}/og-image.png">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="${esc(page.title)}">
<meta name="twitter:description" content="${esc(page.desc)}">
<meta name="twitter:image" content="${CANONICAL}/og-image.png">
${alternateLinks(page.path)}
<link rel="icon" type="image/svg+xml" href="/favicon.svg">
<script type="application/ld+json">${JSON.stringify(webpageSchema)}</script>
<script type="application/ld+json">${JSON.stringify(faqSchema)}</script>
<style>
*{box-sizing:border-box}body{margin:0;font-family:system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;color:#17301f;background:#f4f8f5;line-height:1.7}
a{color:#0e7a4b}header{background:#fff;border-bottom:1px solid #e2ede6}.wrap{max-width:960px;margin:auto;padding:0 20px}
header .wrap{display:flex;align-items:center;justify-content:space-between;gap:16px;flex-wrap:wrap;padding-top:14px;padding-bottom:14px}
.logo{font-weight:850;font-size:21px;text-decoration:none;color:#0b2818}
.locale-nav{font-size:14px;color:#526b5c}.locale-nav a{margin:0 4px;text-decoration:none}.locale-nav a[aria-current=page]{font-weight:800;text-decoration:underline}
main{padding-top:34px}h1{font-size:clamp(30px,5vw,46px);line-height:1.18;color:#0b2818;max-width:850px;margin:12px 0 18px}
.lead{font-size:19px;color:#355441;max-width:820px}.hero{background:#fff;border:1px solid #e2ede6;border-radius:18px;padding:28px;margin:24px 0 34px}
section{padding:10px 0 16px}h2{font-size:25px;line-height:1.3;color:#0b2818;margin:16px 0 10px}p{font-size:16.5px;color:#355441}
.faq{background:#fff;border:1px solid #e2ede6;border-radius:12px;padding:14px 18px;margin:10px 0}.faq summary{font-weight:700;cursor:pointer}.faq p{margin-bottom:0}
.cta{display:inline-block;background:#25D366;color:#06130b;font-weight:800;padding:13px 22px;border-radius:999px;text-decoration:none;margin:10px 0}
footer{background:#0b2818;color:#c9e6d4;padding:24px 0;margin-top:48px}footer a{color:#8fe0ae}footer p{color:#c9e6d4;font-size:14px}
</style>
</head>
<body>
<header><div class="wrap"><a class="logo" href="/">FlowBot</a>${languageLinks(page.path)}</div></header>
<main class="wrap">
<div class="hero"><h1>${esc(page.h1)}</h1><p class="lead">${esc(page.intro)}</p><a class="cta" href="/app">${esc(page.cta)}</a></div>
${sections}
<section id="faq"><h2>${page.lang === "es" ? "Preguntas frecuentes" : page.lang === "hi" ? "अक्सर पूछे जाने वाले सवाल" : "Questions fréquentes"}</h2>${faqs}</section>
<div class="hero"><h2>${esc(page.cta)}</h2><p>${esc(page.ctaText)}</p><a class="cta" href="/app">${esc(page.cta)}</a></div>
</main>
<footer><div class="wrap"><strong>FlowBot</strong><p><a href="/">English homepage</a> · <a href="/whatsapp-bot-templates">WhatsApp bot templates</a> · <a href="/how-to-make-a-whatsapp-bot">WhatsApp chatbot guide</a> · <a href="/docs">Documentation</a></p></div></footer>
</body>
</html>`;
}

const entries = pages.map((page) => ({
  path: page.path,
  title: page.title,
  desc: page.desc,
  changefreq: "monthly",
  priority: "0.8"
}));

module.exports = { pages, entries, renderPage, LANGUAGES };
