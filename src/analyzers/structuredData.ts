/**
 * Safe JSON-LD + microdata extraction: business identity (name, category, address), schema types,
 * and contact hints (email, telephone, sameAs profiles). Never throws on malformed markup.
 */
import type { CheerioAPI } from 'cheerio';
import { getDomainWithoutSuffix } from 'tldts';

import type { StructuredData } from '../types.js';

type JsonObject = Record<string, unknown>;

interface SchemaNode {
    types: string[];
    node: JsonObject;
    depth: number;
}

const MAX_BLOCKS = 40;
const MAX_BLOCK_CHARS = 400_000;
const MAX_NODES = 400;

/** schema.org LocalBusiness and its common subtypes (plus medical/legal practices used by local businesses). */
export const LOCAL_BUSINESS_TYPES: ReadonlySet<string> = new Set([
    'LocalBusiness', 'AnimalShelter', 'ArchiveOrganization', 'AutomotiveBusiness', 'AutoBodyShop', 'AutoDealer', 'AutoPartsStore',
    'AutoRental', 'AutoRepair', 'AutoWash', 'GasStation', 'MotorcycleDealer', 'MotorcycleRepair', 'ChildCare', 'Dentist',
    'DryCleaningOrLaundry', 'EmergencyService', 'EmploymentAgency', 'EntertainmentBusiness', 'ArtGallery', 'AmusementPark',
    'FinancialService', 'AccountingService', 'BankOrCreditUnion', 'InsuranceAgency', 'FoodEstablishment', 'Bakery', 'BarOrPub',
    'Brewery', 'CafeOrCoffeeShop', 'Distillery', 'FastFoodRestaurant', 'IceCreamShop', 'Restaurant', 'Winery', 'GovernmentOffice',
    'HealthAndBeautyBusiness', 'BeautySalon', 'DaySpa', 'HairSalon', 'HealthClub', 'NailSalon', 'TattooParlor',
    'HomeAndConstructionBusiness', 'Electrician', 'GeneralContractor', 'HVACBusiness', 'HousePainter', 'Locksmith', 'MovingCompany',
    'Plumber', 'RoofingContractor', 'LegalService', 'Attorney', 'Notary', 'LodgingBusiness', 'BedAndBreakfast', 'Campground', 'Hotel',
    'Motel', 'Resort', 'VacationRental', 'MedicalBusiness', 'MedicalClinic', 'Optician', 'Pharmacy', 'Physician', 'Physiotherapy',
    'VeterinaryCare', 'ProfessionalService', 'RealEstateAgent', 'RecyclingCenter', 'SelfStorage', 'ShoppingCenter',
    'SportsActivityLocation', 'ExerciseGym', 'GolfCourse', 'SportsClub', 'Store', 'BikeStore', 'BookStore', 'ClothingStore',
    'ComputerStore', 'ConvenienceStore', 'DepartmentStore', 'ElectronicsStore', 'Florist', 'FurnitureStore', 'GardenStore',
    'GroceryStore', 'HardwareStore', 'HobbyShop', 'HomeGoodsStore', 'JewelryStore', 'LiquorStore', 'MobilePhoneStore', 'MusicStore',
    'OfficeEquipmentStore', 'PawnShop', 'PetStore', 'ShoeStore', 'SportingGoodsStore', 'TireShop', 'ToyStore', 'WholesaleStore',
    'TravelAgency', 'TouristInformationCenter', 'CleaningService', 'Landscaper',
]);

const ORGANIZATION_TYPES: ReadonlySet<string> = new Set([
    'Organization', 'Corporation', 'NGO', 'EducationalOrganization', 'GovernmentOrganization', 'MedicalOrganization', 'NewsMediaOrganization',
    'OnlineBusiness', 'OnlineStore', 'SportsOrganization', 'PerformingGroup', 'Consortium', 'FundingScheme', 'LibrarySystem', 'Project',
]);

/** Nested value types that describe an entity rather than being one; they are not reported in `schemaTypes`. */
const VALUE_TYPES: ReadonlySet<string> = new Set([
    'PostalAddress', 'GeoCoordinates', 'GeoShape', 'ContactPoint', 'OpeningHoursSpecification', 'ImageObject', 'PropertyValue',
    'EntryPoint', 'SearchAction', 'ReadAction', 'ListItem', 'Rating', 'MonetaryAmount', 'QuantitativeValue', 'Language',
    'SpeakableSpecification', 'DefinedTerm', 'PriceSpecification', 'UnitPriceSpecification', 'Duration', 'Distance', 'Thing',
]);

const BUSINESS_TYPE_RE = /(Business|Contractor|Clinic|Store|Shop|Restaurant|Salon|Dentist|Physician|Attorney|Plumber|Electrician|Locksmith|Agency|Practice|Service)$/;

function normalizeType(value: string): string {
    return value
        .trim()
        .replace(/^https?:\/\/(www\.)?schema\.org\//i, '')
        .replace(/^schema:/i, '');
}

function typesOf(node: JsonObject): string[] {
    const raw = node['@type'];
    const list = Array.isArray(raw) ? raw : raw === undefined ? [] : [raw];
    return list.filter((t): t is string => typeof t === 'string' && t.trim() !== '').map(normalizeType);
}

/** True for any LocalBusiness-like type (official subtypes or names that clearly describe a local business). */
export function isLocalBusinessType(type: string): boolean {
    if (LOCAL_BUSINESS_TYPES.has(type)) return true;
    if (type === 'Service' || type === 'WebSite' || type === 'OnlineBusiness' || type === 'OnlineStore') return false;
    return BUSINESS_TYPE_RE.test(type);
}

/** Lenient JSON.parse for real-world JSON-LD (HTML comments, CDATA, raw control characters). */
export function parseJsonLdBlock(text: string): unknown {
    const cleaned = text
        .trim()
        .replace(/^\s*<!--/, '')
        .replace(/-->\s*$/, '')
        .replace(/^\s*\/\/\s*<!\[CDATA\[/, '')
        .replace(/^\s*<!\[CDATA\[/, '')
        .replace(/\/\/\s*\]\]>\s*$/, '')
        .replace(/\]\]>\s*$/, '')
        .trim();
    if (!cleaned) return null;
    try {
        return JSON.parse(cleaned);
    } catch {
        try {
            // Unescaped newlines / tabs inside strings are the most common breakage.
            return JSON.parse(cleaned.replace(/[\u0000-\u001f]+/g, ' '));
        } catch {
            return null;
        }
    }
}

function collectNodes(value: unknown, depth: number, out: SchemaNode[]): void {
    if (out.length >= MAX_NODES || depth > 8 || value === null || typeof value !== 'object') return;
    if (Array.isArray(value)) {
        for (const item of value) collectNodes(item, depth, out);
        return;
    }
    const node = value as JsonObject;
    const types = typesOf(node);
    if (types.length > 0) out.push({ types, node, depth });
    for (const [key, child] of Object.entries(node)) {
        if (key === '@context') continue;
        if (child && typeof child === 'object') collectNodes(child, key === '@graph' ? depth : depth + 1, out);
    }
}

const str = (value: unknown): string | null => {
    if (typeof value === 'string') return value.replace(/\s+/g, ' ').trim() || null;
    if (typeof value === 'number') return String(value);
    if (Array.isArray(value)) {
        for (const item of value) {
            const s = str(item);
            if (s) return s;
        }
    }
    if (value && typeof value === 'object' && '@value' in (value as JsonObject)) return str((value as JsonObject)['@value']);
    return null;
};

/** Formats a schema.org PostalAddress (or plain string) as "street, city, region postal, country". */
export function formatAddress(value: unknown): string | null {
    if (typeof value === 'string') return value.replace(/\s+/g, ' ').trim() || null;
    if (Array.isArray(value)) {
        for (const item of value) {
            const formatted = formatAddress(item);
            if (formatted) return formatted;
        }
        return null;
    }
    if (!value || typeof value !== 'object') return null;
    const a = value as JsonObject;
    const country = a['addressCountry'];
    const countryText = country && typeof country === 'object' ? str((country as JsonObject)['name']) : str(country);
    const regionPostal = [str(a['addressRegion']), str(a['postalCode'])].filter(Boolean).join(' ');
    const parts = [str(a['streetAddress']), str(a['addressLocality']), regionPostal || null, countryText].filter((p): p is string => Boolean(p));
    return parts.length > 0 ? parts.join(', ') : null;
}

function addressCountryOf(value: unknown): string | null {
    if (Array.isArray(value)) {
        for (const item of value) {
            const c = addressCountryOf(item);
            if (c) return c;
        }
        return null;
    }
    if (!value || typeof value !== 'object') return null;
    const country = (value as JsonObject)['addressCountry'];
    if (country && typeof country === 'object') return str((country as JsonObject)['name']) ?? str((country as JsonObject)['identifier']);
    return str(country);
}

function businessScore(node: SchemaNode): number {
    let best = 0;
    for (const type of node.types) {
        if (isLocalBusinessType(type)) best = Math.max(best, 3);
        else if (ORGANIZATION_TYPES.has(type)) best = Math.max(best, 2);
    }
    if (best === 0) return 0;
    const hasName = Boolean(str(node.node['name']));
    const hasAddress = Boolean(formatAddress(node.node['address']));
    return best + (hasName ? 0.5 : 0) + (hasAddress ? 0.25 : 0) - node.depth * 0.1;
}

/** Most specific type of a business node: prefers e.g. "Plumber" over "LocalBusiness" over "Organization". */
function primaryType(types: string[]): string {
    const generic = new Set(['Thing', 'Organization', 'LocalBusiness', 'Corporation', 'Place']);
    return types.find((t) => !generic.has(t)) ?? types.find((t) => t === 'LocalBusiness') ?? types[0]!;
}

function collectStrings(value: unknown, out: string[]): void {
    if (typeof value === 'string' && value.trim()) out.push(value.trim());
    else if (Array.isArray(value)) for (const item of value) collectStrings(item, out);
}

/** Parses every JSON-LD block and microdata itemtype on the page. */
export function extractStructuredData($: CheerioAPI): StructuredData {
    const nodes: SchemaNode[] = [];
    let blocks = 0;
    $('script[type]').each((_, el) => {
        if (blocks >= MAX_BLOCKS) return;
        const type = ($(el).attr('type') ?? '').toLowerCase();
        if (!type.startsWith('application/ld+json')) return;
        blocks++;
        const text = $(el).text();
        if (!text || text.length > MAX_BLOCK_CHARS) return;
        collectNodes(parseJsonLdBlock(text), 0, nodes);
    });

    const microdataTypes: string[] = [];
    $('[itemtype]').each((_, el) => {
        for (const t of ($(el).attr('itemtype') ?? '').split(/\s+/)) {
            if (/schema\.org\//i.test(t)) {
                const name = normalizeType(t).replace(/\/$/, '');
                if (name) microdataTypes.push(name);
            }
        }
    });

    const schemaTypes: string[] = [];
    for (const type of [...nodes.flatMap((n) => n.types), ...microdataTypes]) {
        if (!VALUE_TYPES.has(type) && !schemaTypes.includes(type)) schemaTypes.push(type);
    }

    let business: SchemaNode | null = null;
    let bestScore = 0;
    for (const node of nodes) {
        const score = businessScore(node);
        if (score > bestScore) {
            bestScore = score;
            business = node;
        }
    }
    const website = nodes.find((n) => n.types.includes('WebSite'));

    let businessAddress = business ? formatAddress(business.node['address']) : null;
    let addressCountry = business ? addressCountryOf(business.node['address']) : null;
    if (!businessAddress) {
        for (const n of nodes) {
            const candidate = n.types.includes('PostalAddress') ? formatAddress(n.node) : formatAddress(n.node['address']);
            if (candidate) {
                businessAddress = candidate;
                addressCountry = n.types.includes('PostalAddress') ? addressCountryOf([n.node]) : addressCountryOf(n.node['address']);
                break;
            }
        }
    }

    const emails: string[] = [];
    const telephones: string[] = [];
    const sameAs: string[] = [];
    for (const n of nodes) {
        collectStrings(n.node['email'], emails);
        collectStrings(n.node['telephone'], telephones);
        collectStrings(n.node['sameAs'], sameAs);
    }

    return {
        hasSchemaMarkup: schemaTypes.length > 0,
        schemaTypes: schemaTypes.slice(0, 15),
        hasLocalBusinessSchema: [...nodes.flatMap((n) => n.types), ...microdataTypes].some(isLocalBusinessType),
        businessName: business ? str(business.node['name']) : null,
        websiteName: website ? str(website.node['name']) : null,
        businessCategory: business ? primaryType(business.types) : null,
        businessAddress,
        addressCountry,
        emails: [...new Set(emails.map((e) => e.replace(/^mailto:/i, '').trim()))],
        telephones: [...new Set(telephones)],
        sameAs: [...new Set(sameAs)],
    };
}

const GENERIC_TITLE_PART = /^(home|homepage|home page|welcome|index|main|start|official (web)?site|untitled|accueil|inicio|startseite)$/i;

/**
 * Turns a page `<title>` into a business name: splits on " | ", " – ", " — ", " - ", " · ", " » ", ": ",
 * drops generic parts ("Home", "Welcome"), and prefers the part that matches the site's domain brand.
 */
export function cleanTitle(title: string | null, hostname: string): string | null {
    if (!title) return null;
    const normalized = title.replace(/\s+/g, ' ').trim().replace(/^(welcome to|home of|homepage of)\s+/i, '');
    const parts = normalized
        .split(/\s+[|–—·•»]\s+|\s*\|\s*|\s+-\s+|:\s+/)
        .map((p) => p.trim().replace(/^(welcome to|home of)\s+/i, ''))
        .filter(Boolean);
    const meaningful = parts.filter((p) => !GENERIC_TITLE_PART.test(p));
    if (meaningful.length === 0) return parts[0] ?? null;

    const host = hostname.toLowerCase().replace(/^www\./, '');
    const brand = (getDomainWithoutSuffix(host) ?? host.split('.')[0] ?? '').replace(/[^a-z0-9]/g, '');
    const squash = (s: string): string => s.toLowerCase().replace(/[^a-z0-9]/g, '');
    const match = brand.length >= 3 ? meaningful.find((p) => squash(p).length >= 3 && (squash(p).includes(brand) || brand.includes(squash(p)))) : undefined;
    return (match ?? meaningful[0]!).slice(0, 120);
}
