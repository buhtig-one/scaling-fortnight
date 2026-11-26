/**
 * Third-party fingerprints. Every pattern targets *markup or resource URLs*, never plain body copy, so a
 * sentence like "we're not on Calendly" cannot trigger a detection.
 *
 *  - `src`    is matched against the "resource haystack": script/iframe/link/a/form/embed URLs plus inline
 *             <script> and <noscript> code.
 *  - `markup` is matched against the raw HTML and must be anchored to an attribute (class / id / data-*).
 */

export interface Signature {
    name: string;
    src?: readonly RegExp[];
    markup?: readonly RegExp[];
}

export interface MatchContext {
    haystack: string;
    html: string;
}

/** Host-anchored: the char before the domain must not be a letter/digit/hyphen, so "local.com" never matches "cal.com". */
export const host = (domain: string): RegExp => new RegExp(`(?:^|[^a-z0-9-])${domain.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`, 'i');

/** A class or id attribute containing `token` as a whole word. */
export const cls = (token: string): RegExp => new RegExp(`(?:class|id)\\s*=\\s*["'][^"']*\\b${token}\\b`, 'i');

export function matchSignatures(ctx: MatchContext, signatures: readonly Signature[]): string[] {
    const found: string[] = [];
    for (const sig of signatures) {
        if (sig.src?.some((p) => p.test(ctx.haystack)) || sig.markup?.some((p) => p.test(ctx.html))) found.push(sig.name);
    }
    return found;
}

export const BOOKING_PROVIDERS: readonly Signature[] = [
    { name: 'Calendly', src: [host('calendly.com')] },
    { name: 'Acuity Scheduling', src: [host('acuityscheduling.com'), /(?:^|[^a-z0-9-])as\.me\//i] },
    { name: 'Square Appointments', src: [/squareup\.com\/(appointments|book)/i, /square\.site\/book/i, host('book.squareup.com')] },
    { name: 'ServiceTitan', src: [/(?:^|[^a-z0-9-])(?:embed|scheduler|static|book)\.servicetitan\.com/i, /servicetitan[-_]?scheduler|st-scheduler/i] },
    { name: 'Housecall Pro', src: [/(?:^|[^a-z0-9-])(?:book|booking|online-booking)\.housecallpro\.com/i, /housecallpro\.com\/(?:book|online-booking)/i, /HCPWidget/] },
    { name: 'Jobber', src: [/clienthub\.getjobber\.com\/(?:booking|client_hubs\/[^"'\s]*\/(?:public\/)?work_request)/i, /getjobber\.com\/booking/i, /work_request_embed_snippet/i] },
    { name: 'Vagaro', src: [host('vagaro.com')] },
    { name: 'Fresha', src: [host('fresha.com')] },
    { name: 'Mindbody', src: [host('mindbodyonline.com'), host('healcode.com'), host('mindbody.io')] },
    { name: 'Setmore', src: [host('setmore.com')] },
    { name: 'Booksy', src: [host('booksy.com')] },
    { name: 'OpenTable', src: [host('opentable.com'), host('opentable.co.uk')] },
    { name: 'Resy', src: [host('resy.com')] },
    { name: 'SimplyBook.me', src: [host('simplybook.me'), host('simplybook.it'), host('simplybook.asia')] },
    { name: 'Zocdoc', src: [host('zocdoc.com')] },
    { name: 'Jane App', src: [host('janeapp.com')] },
    { name: 'Cal.com', src: [/(?:^|[^a-z0-9.-])(?:app\.)?cal\.com\//i, /\bCal\(\s*["']init["']/] },
    { name: 'Chili Piper', src: [host('chilipiper.com'), /ChiliPiper\.(?:submit|scheduling|deploy|concierge)/] },
    { name: 'SavvyCal', src: [host('savvycal.com')] },
    { name: 'HubSpot Meetings', src: [host('meetings.hubspot.com'), /MeetingsEmbed/], markup: [cls('meetings-iframe-container')] },
    { name: 'Schedulicity', src: [host('schedulicity.com')] },
    { name: 'Booker', src: [host('booker.com')] },
    { name: 'Boulevard', src: [host('joinblvd.com'), host('blvd.co')] },
    { name: 'GlossGenius', src: [host('glossgenius.com')] },
    { name: 'Appointy', src: [host('appointy.com')] },
    { name: 'YouCanBookMe', src: [host('youcanbook.me')] },
    { name: 'Google Calendar Appointments', src: [host('calendar.app.google'), /calendar\.google\.com\/calendar\/(u\/\d+\/)?appointments/i] },
    { name: 'Microsoft Bookings', src: [/outlook\.office365\.com\/(owa\/calendar|book)\//i, host('bookings.cloud.microsoft')] },
    { name: 'Tock', src: [host('exploretock.com')] },
    { name: 'SevenRooms', src: [host('sevenrooms.com')] },
    { name: 'NexHealth', src: [host('nexhealth.com')] },
    { name: 'LocalMed', src: [host('localmed.com')] },
];

export const CHAT_PROVIDERS: readonly Signature[] = [
    {
        name: 'HubSpot Conversations',
        src: [host('js.usemessages.com'), /HubSpotConversations|hsConversationsSettings|hsConversationsOnReady/, /hs-conversations/i],
        markup: [/id\s*=\s*["']hubspot-messages-iframe-container/i, cls('hs-conversations')],
    },
    { name: 'Intercom', src: [host('widget.intercom.io'), host('js.intercomcdn.com'), /intercomSettings|Intercom\(\s*['"]boot/] },
    { name: 'Drift', src: [host('js.driftt.com'), host('js.drift.com'), /\bdrift\.load\(/] },
    { name: 'Crisp', src: [host('client.crisp.chat'), /\$crisp\s*=|CRISP_WEBSITE_ID/] },
    { name: 'Tawk.to', src: [host('embed.tawk.to'), /Tawk_API/] },
    { name: 'LiveChat', src: [host('cdn.livechatinc.com'), /__lc\.license/] },
    { name: 'Zendesk Chat', src: [/static\.zdassets\.com\/ekr\//i, host('v2.zopim.com'), /\bzE\(\s*['"]messenger/] },
    { name: 'Tidio', src: [host('code.tidio.co')] },
    { name: 'Podium', src: [host('connect.podium.com'), /PodiumWebChat/], markup: [cls('podium-webchat')] },
    { name: 'Birdeye', src: [host('birdeye.com/embed'), host('widgets.birdeye.com'), /birdeye\.com\/[^"'\s]*webchat/i] },
    { name: 'Olark', src: [host('static.olark.com')] },
    { name: 'Freshchat', src: [host('wchat.freshchat.com'), /fcWidget\.init/] },
    { name: 'Gorgias', src: [host('gorgias.chat')] },
    {
        name: 'WhatsApp',
        src: [/(?:^|[^a-z0-9-])wa\.me\/(?:\+?\d|message\/)/i, /api\.whatsapp\.com\/send/i, /web\.whatsapp\.com\/send/i, host('widget.wati.io'), host('static.getbutton.io')],
        markup: [cls('joinchat'), cls('ht-ctc'), cls('wa-chat-box')],
    },
    { name: 'Facebook Messenger', src: [/xfbml\.customerchat\.js/i, /(?:^|[^a-z0-9-])m\.me\/[a-z0-9.]{3,}/i], markup: [cls('fb-customerchat')] },
    { name: 'Smartsupp', src: [host('smartsuppchat.com')] },
    { name: 'Zoho SalesIQ', src: [host('salesiq.zoho.com'), host('salesiq.zohopublic.com')] },
    { name: 'LeadConnector Chat', src: [host('widgets.leadconnectorhq.com'), /chat-widget[^"']*leadconnector/i] },
    { name: 'Qualified', src: [host('js.qualified.com')] },
    { name: 'HelpCrunch', src: [host('widget.helpcrunch.com')] },
    { name: 'Chatra', src: [host('call.chatra.io'), /ChatraID/] },
    { name: 'Re:amaze', src: [host('cdn.reamaze.com')] },
    { name: 'Front Chat', src: [host('chat-assets.frontapp.com')] },
    { name: 'Chatwoot', src: [/chatwootSDK/] },
    { name: 'Gist', src: [host('widget.getgist.com')] },
];

export const ANALYTICS_PROVIDERS: readonly Signature[] = [
    { name: 'Google Analytics 4', src: [/gtag\/js\?id=G-[A-Z0-9]+/i, /gtag\(\s*['"]config['"]\s*,\s*['"]G-[A-Z0-9]+/i] },
    { name: 'Google Tag Manager', src: [/googletagmanager\.com\/gtm\.js/i, /googletagmanager\.com\/ns\.html/i, /\bGTM-[A-Z0-9]{4,10}\b/] },
    { name: 'Universal Analytics (legacy)', src: [/google-analytics\.com\/(analytics|ga)\.js/i, /\bUA-\d{4,10}-\d{1,4}\b/] },
    { name: 'Microsoft Clarity', src: [host('clarity.ms')] },
    { name: 'Hotjar', src: [host('static.hotjar.com'), /\bhjSettings\b/] },
    { name: 'HubSpot Analytics', src: [host('js.hs-scripts.com'), host('js.hs-analytics.net')] },
    { name: 'Plausible', src: [host('plausible.io/js')] },
    { name: 'Matomo', src: [/matomo\.js|piwik\.js/i, /_paq\.push\(/] },
    { name: 'Fathom', src: [host('cdn.usefathom.com')] },
    { name: 'Adobe Analytics', src: [host('assets.adobedtm.com'), /AppMeasurement/] },
    { name: 'Segment', src: [host('cdn.segment.com')] },
    { name: 'Mixpanel', src: [host('cdn.mxpnl.com'), /mixpanel\.init\(/] },
    { name: 'Heap', src: [host('cdn.heapanalytics.com'), /\bheap\.load\(/] },
    { name: 'Amplitude', src: [host('cdn.amplitude.com'), /amplitude\.getInstance\(\)\.init|\bamplitude\.init\(/] },
    { name: 'PostHog', src: [/\bposthog\.init\(/, host('us.i.posthog.com'), host('eu.i.posthog.com'), host('app.posthog.com')] },
];

/** Paid-advertising conversion / retargeting pixels: a strong signal that the business spends on ads. */
export const AD_PIXELS: readonly Signature[] = [
    {
        name: 'Google Ads',
        src: [/googleadservices\.com\/pagead\/conversion/i, /googleads\.g\.doubleclick\.net\/pagead\/(?:viewthrough)?conversion/i, /\bAW-\d{6,12}\b/, /google_conversion_id\s*[=:]/],
    },
    { name: 'Meta Pixel', src: [/connect\.facebook\.net\/[^"'\s]*\/fbevents\.js/i, /\bfbq\(\s*['"](?:init|track|trackCustom)['"]/, /facebook\.com\/tr\?[^"'\s]*id=\d+/i] },
    { name: 'TikTok Pixel', src: [/analytics\.tiktok\.com\/i18n\/pixel/i, /\bttq\.(?:load|page|track)\(/] },
    { name: 'LinkedIn Insight Tag', src: [/snap\.licdn\.com\/li\.lms-analytics/i, /_linkedin_partner_id/, /px\.ads\.linkedin\.com/i] },
    { name: 'Microsoft Ads (UET)', src: [/bat\.bing\.com\/(?:bat\.js|action)/i, /\buetq\b/] },
    { name: 'Pinterest Tag', src: [/s\.pinimg\.com\/ct\/core\.js/i, /\bpintrk\(/, /ct\.pinterest\.com\/v3/i] },
    { name: 'Snap Pixel', src: [/sc-static\.net\/scevent\.min\.js/i, /\bsnaptr\(/] },
    { name: 'X Ads Pixel', src: [/static\.ads-twitter\.com\/uwt\.js/i, /\btwq\(\s*['"](?:init|config|event|track)['"]/, /analytics\.twitter\.com\/i\/adsct/i] },
    { name: 'Reddit Pixel', src: [/redditstatic\.com\/ads\/pixel\.js/i, /\brdt\(\s*['"]init['"]/] },
];

/** Extra fingerprints that only appear inside a published Google Tag Manager container (gtm.js). */
export const GTM_AD_PIXELS: readonly Signature[] = [
    { name: 'Google Ads', src: [/"function"\s*:\s*"__(?:awct|sp)"/] },
    { name: 'Microsoft Ads (UET)', src: [/"function"\s*:\s*"__baut"/] },
];

/** Embedded lead-capture tools that count as a contact form even when there is no native <form>. */
export const FORM_PROVIDERS: readonly Signature[] = [
    { name: 'HubSpot Form', src: [host('hsforms.net'), host('hsforms.com'), /hbspt\.forms\.create/], markup: [cls('hbspt-form'), cls('hs-form')] },
    { name: 'Typeform', src: [host('embed.typeform.com'), host('form.typeform.com'), /typeform\.com\/to\//i], markup: [/\sdata-tf-(?:widget|popup|slider|live|popover)\s*=/i] },
    { name: 'Jotform', src: [host('form.jotform.com'), host('jotfor.ms'), /jotform\.com\/(?:jsform\/|form\/)?\d{6,}/i] },
    { name: 'Tally', src: [host('tally.so/embed'), host('tally.so/widgets'), host('tally.so/r')], markup: [/\sdata-tally-(?:src|open)\s*=/i] },
    { name: 'Gravity Forms', markup: [cls('gform_wrapper'), /id\s*=\s*["']gform_\d+["']/i] },
    { name: 'WPForms', markup: [cls('wpforms-form'), cls('wpforms-container')] },
    { name: 'Contact Form 7', markup: [cls('wpcf7-form'), /class\s*=\s*["'](?:[^"']*\s)?wpcf7(?:\s[^"']*)?["']/i] },
    { name: 'Ninja Forms', markup: [cls('nf-form-cont')] },
    { name: 'Fluent Forms', markup: [cls('fluentform'), cls('frm-fluent-form')] },
    { name: 'Formidable Forms', markup: [cls('frm_forms')] },
    { name: 'Elementor Form', markup: [cls('elementor-form')] },
    { name: 'Formspree', src: [host('formspree.io')] },
    { name: 'Paperform', src: [host('paperform.co')], markup: [/\sdata-paperform-id\s*=/i] },
    { name: 'Wufoo', src: [/wufoo\.com\/(forms|embed|scripts\/embed)/i] },
    { name: 'Formstack', src: [/formstack\.com\/forms/i] },
    { name: 'Google Forms', src: [/docs\.google\.com\/forms\//i, host('forms.gle')] },
    { name: 'Microsoft Forms', src: [/forms\.office\.com\/|forms\.microsoft\.com\//i] },
    { name: 'Zoho Forms', src: [host('forms.zohopublic.com')] },
    { name: 'Cognito Forms', src: [host('cognitoforms.com')] },
    { name: '123FormBuilder', src: [host('123formbuilder.com')] },
    { name: 'Marketo Form', src: [/MktoForms2\.loadForm/], markup: [/id\s*=\s*["']mktoForm_\d+/i] },
    { name: 'Pardot Form', src: [/go\.pardot\.com\/l\//i] },
    { name: 'Salesforce Web-to-Lead', src: [/webto\.salesforce\.com\/servlet\/servlet\.WebToLead/i] },
    { name: 'LeadConnector Form', src: [/leadconnectorhq\.com\/widget\/(?:form|survey)/i, /link\.msgsndr\.com\/js\/form_embed\.js/i] },
    { name: 'Squarespace Form', markup: [cls('sqs-block-form')] },
    {
        name: 'Calendly Embed',
        src: [/assets\.calendly\.com\/assets\/external\/widget\.js/i, /Calendly\.init(?:Inline|Popup|Badge)Widget/],
        markup: [cls('calendly-inline-widget'), /<iframe[^>]+src\s*=\s*["'][^"']*calendly\.com/i],
    },
    { name: 'Jobber Request Form', src: [/clienthub\.getjobber\.com\/client_hubs\/[^"'\s]*\/(?:public\/)?work_request/i, /work_request_embed_snippet/i] },
    { name: 'ServiceTitan Scheduler', src: [/(?:^|[^a-z0-9-])(?:embed|scheduler|static)\.servicetitan\.com/i, /servicetitan[-_]?scheduler|st-scheduler/i] },
    { name: 'Housecall Pro Booking Widget', src: [/online-booking\.housecallpro\.com/i, /HCPWidget/, /housecallpro\.com\/[^"'\s]*lead[-_]?form/i] },
];

/** Embedded request widgets from field-service software are, by design, quote / service-request forms. */
export const QUOTE_FORM_PROVIDERS: ReadonlySet<string> = new Set(['Jobber Request Form', 'ServiceTitan Scheduler', 'Housecall Pro Booking Widget']);

export interface PlatformSignature {
    name: string;
    /** Strong evidence: `<meta name="generator">` content. */
    generator?: RegExp;
    /** Strong evidence: [header-name pattern, header-value pattern]. */
    headers?: ReadonlyArray<readonly [RegExp, RegExp]>;
    /** Weaker evidence: markup / asset paths in the raw HTML. */
    html?: readonly RegExp[];
}

/**
 * Ordered for the weak (HTML-only) pass: self-hosted CMSs with very specific asset paths first, then hosted
 * builders, then frameworks. Strong evidence (generator tag, response headers) always wins over weak evidence.
 */
export const PLATFORMS: readonly PlatformSignature[] = [
    {
        name: 'WordPress',
        generator: /wordpress/i,
        headers: [
            [/^link$/, /api\.w\.org/i],
            [/^x-powered-by$/, /wp engine|wordpress/i],
            [/^x-pingback$/, /xmlrpc\.php/i],
        ],
        html: [/\/wp-content\//i, /\/wp-includes\//i, /\/wp-json\//i],
    },
    { name: 'Joomla', generator: /joomla/i, html: [/\/media\/jui\//i, /\/components\/com_[a-z]/i, /option=com_[a-z]/i] },
    {
        name: 'Drupal',
        generator: /drupal/i,
        headers: [
            [/^x-drupal-/, /./],
            [/^x-generator$/, /drupal/i],
        ],
        html: [/\/sites\/default\/files\//i, /drupal-settings-json/i, /Drupal\.settings/, /\/core\/misc\/drupal\.js/i],
    },
    { name: 'Magento', headers: [[/^x-magento-/, /./]], html: [/text\/x-magento-init/i, /\/static\/version\d+\/frontend\//i] },
    { name: 'Ghost', generator: /\bghost\b/i, headers: [[/^x-ghost-/, /./]], html: [/\/ghost\/api\/content\//i] },
    {
        name: 'Wix',
        generator: /wix\.com/i,
        headers: [
            [/^x-wix-/, /./],
            [/^server$/, /pepyaka/i],
        ],
        html: [/static\.wixstatic\.com/i, /static\.parastorage\.com/i],
    },
    { name: 'Squarespace', generator: /squarespace/i, headers: [[/^server$/, /squarespace/i]], html: [/static1\.squarespace\.com/i, /assets\.squarespace\.com/i, /SQUARESPACE_CONTEXT/] },
    {
        name: 'Webflow',
        generator: /webflow/i,
        html: [/\sdata-wf-(?:site|page)\s*=/i, /(?:assets|assets-global|cdn\.prod|uploads-ssl)\.website-files\.com/i, /uploads-ssl\.webflow\.com/i],
    },
    { name: 'Framer', generator: /framer/i, html: [/framerusercontent\.com/i, /\sdata-framer-[a-z-]+\s*=/i, /events\.framer\.com/i] },
    { name: 'Duda', html: [/multiscreensite\.com/i, /dudamobile\.com/i, /l?irp\.cdn-website\.com/i] },
    { name: 'GoDaddy Website Builder', generator: /starfield|go ?daddy/i, html: [/img1\.wsimg\.com/i] },
    { name: 'Weebly', generator: /weebly/i, html: [/editmysite\.com/i, /weebly\.com\/weebly/i] },
    { name: 'Carrd', generator: /carrd/i, html: [/(?:^|[^a-z0-9-])carrd\.co\b/i] },
    { name: 'BigCommerce', headers: [[/^x-bc-/, /./]], html: [/cdn\d*\.bigcommerce\.com/i] },
    {
        name: 'Shopify',
        headers: [
            [/^x-shopify-/, /./],
            [/^x-shopid$/, /./],
            [/^powered-by$/, /shopify/i],
            [/^x-sorting-hat-/, /./],
        ],
        html: [/Shopify\.theme/, /Shopify\.shop\s*=/, /cdn\.shopify\.com\/s\/files\/[^"'\s]*\/t\/\d+\//i, /\bshopify-section\b/i],
    },
    { name: 'HubSpot CMS', generator: /hubspot/i, headers: [[/^x-hs-/, /./]], html: [/\bhs_cos_wrapper\b/i, /\/hs-fs\/hubfs\//i] },
    { name: 'Craft CMS', headers: [[/^x-powered-by$/, /craft cms/i]] },
    {
        name: 'Next.js',
        headers: [
            [/^x-powered-by$/, /next\.js/i],
            [/^x-nextjs-/, /./],
        ],
        html: [/__NEXT_DATA__/, /\/_next\/static\//i],
    },
    { name: 'Nuxt', headers: [[/^x-powered-by$/, /nuxt/i]], html: [/__NUXT__/, /\/_nuxt\//i] },
    { name: 'Gatsby', generator: /gatsby/i, html: [/id\s*=\s*["']___gatsby["']/i] },
];

export interface TechSignature {
    name: string;
    headers?: ReadonlyArray<readonly [RegExp, RegExp]>;
    html?: readonly RegExp[];
}

/** Hosting, CDN, server and front-end hints, mostly from response headers. */
export const TECH_STACK: readonly TechSignature[] = [
    { name: 'Cloudflare', headers: [[/^cf-ray$/, /./], [/^server$/, /cloudflare/i]], html: [/\/cdn-cgi\//i] },
    { name: 'Vercel', headers: [[/^x-vercel-/, /./], [/^server$/, /vercel/i]] },
    { name: 'Netlify', headers: [[/^x-nf-request-id$/, /./], [/^server$/, /netlify/i]] },
    { name: 'Amazon CloudFront', headers: [[/^x-amz-cf-id$/, /./], [/^via$/, /cloudfront/i]] },
    { name: 'Fastly', headers: [[/^x-fastly-request-id$/, /./], [/^fastly-/, /./]] },
    { name: 'Akamai', headers: [[/^x-akamai-/, /./], [/^server$/, /akamai/i]] },
    { name: 'GitHub Pages', headers: [[/^x-github-request-id$/, /./], [/^server$/, /^github\.com$/i]] },
    { name: 'WP Engine', headers: [[/^wpe-backend$/, /./], [/^x-wpe-/, /./], [/^x-powered-by$/, /wp engine/i]] },
    { name: 'Kinsta', headers: [[/^x-kinsta-cache$/, /./]] },
    { name: 'Sucuri', headers: [[/^x-sucuri-/, /./]] },
    { name: 'LiteSpeed', headers: [[/^server$/, /litespeed/i], [/^x-litespeed-cache$/, /./]] },
    { name: 'Nginx', headers: [[/^server$/, /nginx/i]] },
    { name: 'OpenResty', headers: [[/^server$/, /openresty/i]] },
    { name: 'Apache', headers: [[/^server$/, /apache/i]] },
    { name: 'IIS', headers: [[/^server$/, /microsoft-iis/i]] },
    { name: 'Caddy', headers: [[/^server$/, /caddy/i]] },
    { name: 'PHP', headers: [[/^x-powered-by$/, /php/i]] },
    { name: 'ASP.NET', headers: [[/^x-powered-by$/, /asp\.net/i], [/^x-aspnet-version$/, /./]] },
    { name: 'Express', headers: [[/^x-powered-by$/, /express/i]] },
    { name: 'Next.js', headers: [[/^x-powered-by$/, /next\.js/i], [/^x-nextjs-/, /./]], html: [/__NEXT_DATA__/, /\/_next\/static\//i] },
    { name: 'React', html: [/\sdata-reactroot/i, /react(?:-dom)?(?:\.production)?(?:\.min)?\.js/i] },
    { name: 'Vue.js', html: [/\sdata-v-[a-f0-9]{8}\b/i, /vue(?:\.runtime)?(?:\.global)?(?:\.prod)?(?:\.min)?\.js/i, /__NUXT__/] },
    { name: 'Angular', html: [/\sng-version\s*=/i] },
    { name: 'jQuery', html: [/jquery(?:[.-]\d[\d.]*)?(?:\.min)?\.js/i] },
    { name: 'Bootstrap', html: [/bootstrap(?:\.bundle)?(?:\.min)?\.(?:css|js)/i] },
    { name: 'Elementor', html: [cls('elementor')] },
    { name: 'Divi', html: [cls('et_pb_section'), /\/themes\/Divi\//i] },
    { name: 'WooCommerce', html: [cls('woocommerce'), /\/plugins\/woocommerce\//i] },
];

export function headerMatches(headers: Record<string, string | string[] | undefined>, rules: ReadonlyArray<readonly [RegExp, RegExp]>): boolean {
    for (const [name, value] of Object.entries(headers)) {
        if (value === undefined) continue;
        const text = Array.isArray(value) ? value.join(' ') : String(value);
        const lower = name.toLowerCase();
        if (rules.some(([n, v]) => n.test(lower) && v.test(text))) return true;
    }
    return false;
}
