# ruff: noqa: E501 - the tables are read as rows
"""Countries, regions, cities, currencies and dialling codes, as forms and people write them.

Every country goes by one name here ("united kingdom"), whatever the page calls it: "UK", "Great
Britain", "Royaume-Uni", "British". The names are the ones `matching` uses."""

from __future__ import annotations

import re
import unicodedata

# name | other names (also in the languages forms come in) | people | dialling code | currency
_TABLE = """
afghanistan||afghan|93|AFN
albania||albanian|355|ALL
algeria|algerie|algerian|213|DZD
angola||angolan|244|AOA
argentina|argentinien,argentine|argentinian|54|ARS
armenia||armenian|374|AMD
australia|australien,australie|australian|61|AUD
austria|osterreich,autriche,oostenrijk|austrian|43|EUR
azerbaijan||azerbaijani|994|AZN
bahrain||bahraini|973|BHD
bangladesh||bangladeshi|880|BDT
belarus||belarusian|375|BYN
belgium|belgique,belgien,belgie,belgica,belgio|belgian|32|EUR
benin||beninese|229|XOF
bolivia||bolivian|591|BOB
bosnia and herzegovina|bosnia|bosnian|387|BAM
botswana||motswana,batswana|267|BWP
brazil|brasil,brasilien,bresil|brazilian|55|BRL
bulgaria|bulgarie|bulgarian|359|BGN
burkina faso||burkinabe|226|XOF
burundi||burundian|257|BIF
cambodia||cambodian|855|KHR
cameroon|cameroun|cameroonian|237|XAF
canada|kanada|canadian|1|CAD
cape verde|cabo verde|cape verdean|238|CVE
chile||chilean|56|CLP
china|chine,mainland china|chinese|86|CNY
colombia|kolumbien|colombian|57|COP
costa rica||costa rican|506|CRC
croatia|kroatien,hrvatska|croatian|385|EUR
cuba||cuban|53|CUP
cyprus|zypern|cypriot|357|EUR
czechia|czech republic,tschechien|czech|420|CZK
democratic republic of the congo|dr congo,drc|congolese|243|CDF
denmark|danemark,danmark,dinamarca|danish|45|DKK
dominican republic||dominican|1|DOP
ecuador||ecuadorian|593|USD
egypt|egypte|egyptian|20|EGP
el salvador||salvadoran|503|USD
estonia|estland|estonian|372|EUR
eswatini|swaziland|swazi|268|SZL
ethiopia||ethiopian|251|ETB
fiji||fijian|679|FJD
finland|finnland,finlande|finnish|358|EUR
france|frankreich,francia,franca,frankrijk|french|33|EUR
gabon||gabonese|241|XAF
gambia|the gambia|gambian|220|GMD
germany|deutschland,allemagne,alemania,alemanha,duitsland,germania|german|49|EUR
ghana||ghanaian|233|GHS
greece|griechenland,grece,hellas|greek|30|EUR
guatemala||guatemalan|502|GTQ
honduras||honduran|504|HNL
hong kong|hong kong sar||852|HKD
hungary|ungarn,hongrie|hungarian|36|HUF
iceland||icelandic|354|ISK
india|indien,inde|indian|91|INR
indonesia||indonesian|62|IDR
iran||iranian|98|IRR
iraq||iraqi|964|IQD
ireland|irland,irlande,irlanda,republic of ireland,ierland|irish|353|EUR
israel||israeli|972|ILS
italy|italien,italie,italia|italian|39|EUR
ivory coast|cote d ivoire,cote divoire|ivorian|225|XOF
jamaica||jamaican|1|JMD
japan|japon,giappone|japanese|81|JPY
kazakhstan||kazakh|7|KZT
kenya||kenyan|254|KES
kosovo||kosovar|383|EUR
kuwait||kuwaiti|965|KWD
latvia|lettland|latvian|371|EUR
lebanon||lebanese|961|LBP
liberia||liberian|231|LRD
libya||libyan|218|LYD
liechtenstein|||423|CHF
lithuania|litauen|lithuanian|370|EUR
luxembourg|luxemburg,luxemburgo|luxembourgish|352|EUR
madagascar||malagasy|261|MGA
malawi||malawian|265|MWK
malaysia||malaysian|60|MYR
mali||malian|223|XOF
malta||maltese|356|EUR
mauritius||mauritian|230|MUR
mexico|mexiko,mexique|mexican|52|MXN
moldova||moldovan|373|MDL
mongolia||mongolian|976|MNT
montenegro||montenegrin|382|EUR
morocco|maroc,marokko,marruecos|moroccan|212|MAD
mozambique||mozambican|258|MZN
myanmar|burma|burmese|95|MMK
namibia||namibian|264|NAD
nepal||nepali,nepalese|977|NPR
netherlands|the netherlands,holland,nederland,niederlande,pays-bas,pays bas,paises bajos,paises baixos,paesi bassi|dutch|31|EUR
new zealand|neuseeland,aotearoa|new zealander|64|NZD
nicaragua||nicaraguan|505|NIO
niger||nigerien|227|XOF
nigeria||nigerian|234|NGN
north macedonia|macedonia|macedonian|389|MKD
norway|norwegen,norvege,noruega,norge|norwegian|47|NOK
oman||omani|968|OMR
pakistan||pakistani|92|PKR
panama||panamanian|507|USD
paraguay||paraguayan|595|PYG
peru||peruvian|51|PEN
philippines|the philippines|filipino,philippine|63|PHP
poland|polen,pologne,polska,polonia|polish|48|PLN
portugal|portogallo|portuguese|351|EUR
qatar||qatari|974|QAR
romania|rumanien,roumanie|romanian|40|RON
russia|russian federation,russland|russian|7|RUB
rwanda||rwandan|250|RWF
saudi arabia|ksa,kingdom of saudi arabia|saudi|966|SAR
senegal||senegalese|221|XOF
serbia||serbian|381|RSD
sierra leone||sierra leonean|232|SLE
singapore|singapur|singaporean|65|SGD
slovakia|slowakei|slovak|421|EUR
slovenia|slowenien|slovenian|386|EUR
somalia||somali|252|SOS
south africa|sudafrika,rsa|south african|27|ZAR
south korea|korea,republic of korea|south korean,korean|82|KRW
spain|spanien,espagne,espana,espanha,spanje,spagna|spanish|34|EUR
sri lanka||sri lankan|94|LKR
sudan||sudanese|249|SDG
sweden|schweden,suede,suecia,zweden,sverige|swedish|46|SEK
switzerland|schweiz,suisse,suiza,svizzera,zwitserland|swiss|41|CHF
taiwan||taiwanese|886|TWD
tanzania||tanzanian|255|TZS
thailand||thai|66|THB
togo||togolese|228|XOF
trinidad and tobago|trinidad|trinidadian|1|TTD
tunisia|tunisie|tunisian|216|TND
turkey|turkiye,turkei|turkish|90|TRY
uganda||ugandan|256|UGX
ukraine||ukrainian|380|UAH
united arab emirates|uae,emirates|emirati|971|AED
united kingdom|great britain,britain,england,scotland,wales,northern ireland,vereinigtes konigreich,royaume uni,royaume-uni,reino unido,verenigd koninkrijk,regno unito,grossbritannien,uk and northern ireland|british,english citizen,scottish,welsh|44|GBP
united states|united states of america,usa,america,vereinigte staaten,etats unis,etats-unis,estados unidos,verenigde staten,stati uniti|american|1|USD
uruguay||uruguayan|598|UYU
uzbekistan||uzbek|998|UZS
venezuela||venezuelan|58|VES
vietnam|viet nam|vietnamese|84|VND
andorra||andorran|376|EUR
antigua and barbuda|antigua|antiguan|1268|XCD
bahamas|the bahamas|bahamian|1242|BSD
barbados||barbadian|1246|BBD
belize||belizean|501|BZD
bhutan||bhutanese|975|BTN
brunei|brunei darussalam|bruneian|673|BND
central african republic||central african|236|XAF
comoros||comorian|269|KMF
djibouti||djiboutian|253|DJF
equatorial guinea||equatorial guinean,equatoguinean|240|XAF
eritrea||eritrean|291|ERN
grenada||grenadian|1473|XCD
guinea-bissau|guinea bissau|bissau-guinean|245|XOF
guyana||guyanese|592|GYD
haiti||haitian|509|HTG
kiribati||i-kiribati|686|AUD
kyrgyzstan||kyrgyz|996|KGS
laos||laotian|856|LAK
lesotho||basotho,mosotho|266|LSL
maldives|the maldives|maldivian|960|MVR
marshall islands||marshallese|692|USD
mauritania||mauritanian|222|MRU
monaco||monegasque|377|EUR
nauru||nauruan|674|AUD
north korea|democratic people's republic of korea,dprk|north korean|850|KPW
palau||palauan|680|USD
palestine|palestinian territories,state of palestine|palestinian|970|ILS
papua new guinea||papua new guinean|675|PGK
puerto rico||puerto rican|1787|USD
republic of the congo|congo-brazzaville||242|XAF
saint lucia|st lucia|saint lucian|1758|XCD
san marino||sammarinese|378|EUR
sao tome and principe||sao tomean|239|STN
seychelles||seychellois|248|SCR
solomon islands||solomon islander|677|SBD
south sudan||south sudanese|211|SSP
suriname||surinamese|597|SRD
syria|syrian arab republic|syrian|963|SYP
tajikistan||tajik|992|TJS
timor-leste|east timor,timor leste|timorese|670|USD
tonga||tongan|676|
turkmenistan||turkmen|993|TMT
tuvalu||tuvaluan|688|AUD
vanuatu||ni-vanuatu|678|VUV
yemen||yemeni|967|YER
zambia||zambian|260|ZMW
zimbabwe||zimbabwean|263|ZWL
"""

NAMES: dict[str, str] = {}  # any name of a country -> its one name
PEOPLE: dict[str, str] = {}  # "nigerian" -> "nigeria"
DIAL: dict[str, str] = {}  # country -> dialling code
CURRENCY: dict[str, str] = {}  # country -> its currency
for _row in _TABLE.strip().splitlines():
    _name, _also, _people, _dial, _cur = _row.split("|")
    for _n in (_name, *filter(None, _also.split(","))):
        NAMES[_n.replace("-", " ")] = _name
    for _n in filter(None, _people.split(",")):
        PEOPLE[_n] = _name
    DIAL[_name] = _dial
    if _cur:
        CURRENCY[_name] = _cur

EU = frozenset(
    "austria belgium bulgaria croatia cyprus czechia denmark estonia finland france germany greece"
    " hungary ireland italy latvia lithuania luxembourg malta netherlands poland portugal romania"
    " slovakia slovenia spain sweden".split()
)
# where a citizen of an EU country, Iceland, Liechtenstein, Norway or Switzerland may work freely
FREE_MOVEMENT = EU | {"iceland", "liechtenstein", "norway", "switzerland"}
_EUROPE = FREE_MOVEMENT | {
    "united kingdom", "serbia", "albania", "bosnia and herzegovina", "montenegro",
    "north macedonia", "kosovo", "moldova", "ukraine", "belarus", "russia", "turkey",
}  # fmt: skip
_AFRICA = frozenset(
    NAMES[n]
    for n in (
        "algeria,angola,benin,botswana,burkina faso,burundi,cameroon,cape verde,dr congo,egypt,"
        "eswatini,ethiopia,gabon,gambia,ghana,ivory coast,kenya,liberia,libya,madagascar,malawi,"
        "mali,mauritius,morocco,mozambique,namibia,niger,nigeria,rwanda,senegal,sierra leone,"
        "somalia,south africa,sudan,tanzania,togo,tunisia,uganda,zambia,zimbabwe"
    ).split(",")
)
_GULF = frozenset({"bahrain", "kuwait", "oman", "qatar", "saudi arabia", "united arab emirates"})
_MIDDLE_EAST = _GULF | {"israel", "lebanon", "iraq", "iran", "turkey", "egypt"}
_APAC = frozenset(
    "australia,bangladesh,cambodia,china,hong kong,india,indonesia,japan,malaysia,mongolia,myanmar,"
    "nepal,new zealand,pakistan,philippines,singapore,south korea,sri lanka,taiwan,thailand,"
    "vietnam,fiji".split(",")
)
_SOUTH = frozenset(
    "argentina,bolivia,brazil,chile,colombia,ecuador,paraguay,peru,uruguay,venezuela".split(",")
)
_NORTH = frozenset({"united states", "canada", "mexico"})
_LATIN = _SOUTH | {
    "mexico", "costa rica", "cuba", "dominican republic", "el salvador", "guatemala", "honduras",
    "nicaragua", "panama",
}  # fmt: skip
REGIONS: dict[str, frozenset[str]] = {
    "european union": EU,
    "european economic area": EU | {"iceland", "liechtenstein", "norway"},
    "schengen area": (EU - {"ireland", "cyprus"})
    | {"iceland", "liechtenstein", "norway", "switzerland"},
    "europe": frozenset(_EUROPE),
    "africa": _AFRICA,
    "west africa": frozenset(
        "benin,burkina faso,cape verde,gambia,ghana,ivory coast,liberia,mali,niger,nigeria,"
        "senegal,sierra leone,togo".split(",")
    ),
    "middle east": _MIDDLE_EAST,
    "gulf": _GULF,
    "emea": frozenset(_EUROPE) | _AFRICA | _MIDDLE_EAST,
    "asia pacific": _APAC,
    "asia": _APAC - {"australia", "new zealand", "fiji"} | _MIDDLE_EAST - {"egypt"},
    "oceania": frozenset({"australia", "new zealand", "fiji"}),
    "north america": _NORTH,
    "south america": _SOUTH,
    "latin america": _LATIN,
    "americas": _NORTH | _LATIN | {"jamaica", "trinidad and tobago"},
}
_REGION_NAMES = {
    **{r: r for r in REGIONS},
    "europaische union": "european union", "union europeenne": "european union",
    "union europea": "european union", "uniao europeia": "european union",
    "europese unie": "european union", "unione europea": "european union",
    "schengen": "schengen area", "schengen zone": "schengen area", "gcc": "gulf",
    "apac": "asia pacific", "latam": "latin america", "the americas": "americas",
    "mena": "middle east", "european economic area": "european economic area",
    "eea": "european economic area", "europa": "europe",
}  # fmt: skip
# short names that are only a place when written in capitals ("join us" is not a country)
_CAPS = {"US": "united states", "UK": "united kingdom", "GB": "united kingdom",
         "EU": "european union", "NZ": "new zealand"}  # fmt: skip

# two-letter codes, read only where a whole option is one ("CA" in a list of countries is Canada)
ISO = {
    code: name
    for code, name in (
        x.split(":")
        for x in (
            "AE:united arab emirates,AR:argentina,AT:austria,AU:australia,BE:belgium,BR:brazil,"
            "CA:canada,CH:switzerland,CL:chile,CN:china,CO:colombia,CZ:czechia,DE:germany,"
            "DK:denmark,EG:egypt,ES:spain,FI:finland,FR:france,GB:united kingdom,GH:ghana,"
            "GR:greece,HU:hungary,IE:ireland,IL:israel,IN:india,IT:italy,JP:japan,KE:kenya,"
            "MX:mexico,NG:nigeria,NL:netherlands,NO:norway,NZ:new zealand,PH:philippines,"
            "PK:pakistan,PL:poland,PT:portugal,RO:romania,RW:rwanda,SE:sweden,SG:singapore,"
            "UK:united kingdom,US:united states,ZA:south africa"
        ).split(",")
    )
}

US_STATES = {
    "alabama": "al", "alaska": "ak", "arizona": "az", "arkansas": "ar", "california": "ca",
    "colorado": "co", "connecticut": "ct", "delaware": "de", "florida": "fl", "hawaii": "hi",
    "idaho": "id", "illinois": "il", "indiana": "in", "iowa": "ia", "kansas": "ks",
    "kentucky": "ky", "louisiana": "la", "maine": "me", "maryland": "md", "massachusetts": "ma",
    "michigan": "mi", "minnesota": "mn", "mississippi": "ms", "missouri": "mo", "montana": "mt",
    "nebraska": "ne", "nevada": "nv", "new hampshire": "nh", "new jersey": "nj",
    "new mexico": "nm", "new york": "ny", "north carolina": "nc", "north dakota": "nd",
    "ohio": "oh", "oklahoma": "ok", "oregon": "or", "pennsylvania": "pa", "rhode island": "ri",
    "south carolina": "sc", "south dakota": "sd", "tennessee": "tn", "texas": "tx", "utah": "ut",
    "vermont": "vt", "virginia": "va", "washington": "wa", "west virginia": "wv",
    "wisconsin": "wi", "wyoming": "wy",
}  # fmt: skip

_CITIES = """
united states:new york city,nyc,san francisco,bay area,los angeles,chicago,boston,seattle,austin,denver,atlanta,miami,dallas,houston,san diego,san jose,philadelphia,phoenix,portland,palo alto,mountain view,brooklyn
united kingdom:london,manchester,edinburgh,glasgow,leeds,bristol,liverpool,belfast,cardiff,sheffield,nottingham
germany:berlin,munich,munchen,hamburg,frankfurt,cologne,koln,stuttgart,dusseldorf,leipzig
france:paris,lyon,marseille,toulouse,bordeaux,lille,nantes
spain:madrid,barcelona,valencia,seville,malaga,sevilla
portugal:lisbon,lisboa,porto
italy:rome,roma,milan,milano,turin,torino,naples,bologna
netherlands:amsterdam,rotterdam,utrecht,eindhoven,the hague
ireland:dublin,cork,galway
belgium:brussels,bruxelles,antwerp,ghent
switzerland:zurich,geneva,basel,lausanne,bern
austria:vienna,wien,graz
sweden:stockholm,gothenburg,malmo
denmark:copenhagen,aarhus
norway:oslo,bergen
finland:helsinki
poland:warsaw,krakow,wroclaw,gdansk
czechia:prague,brno
hungary:budapest
romania:bucharest,cluj
greece:athens
canada:toronto,vancouver,montreal,ottawa,calgary
australia:sydney,melbourne,brisbane,perth
new zealand:auckland,wellington
india:bangalore,bengaluru,mumbai,delhi,new delhi,hyderabad,pune,chennai,gurgaon,noida
singapore:singapore
japan:tokyo,osaka
united arab emirates:dubai,abu dhabi
israel:tel aviv
brazil:sao paulo,rio de janeiro
nigeria:lagos,abuja,ibadan,port harcourt,kano,enugu,benin city,kaduna,abeokuta,uyo,owerri,ilorin
ghana:accra,kumasi
kenya:nairobi,mombasa
south africa:cape town,johannesburg,pretoria,durban
egypt:cairo,alexandria
rwanda:kigali
uganda:kampala
tanzania:dar es salaam
ethiopia:addis ababa
senegal:dakar
ivory coast:abidjan
morocco:casablanca
"""
CITIES = {
    c: line.split(":", 1)[0]
    for line in _CITIES.strip().splitlines()
    for c in line.split(":", 1)[1].split(",")
}


def fold(text: str) -> str:
    """Small letters, no accents, straight quotes: "Königreich" is "konigreich"."""
    t = unicodedata.normalize("NFKD", (text or "").replace("ß", "ss").replace("\u2019", "'"))
    return "".join(ch for ch in t if not unicodedata.combining(ch)).lower()


def tidy(text: str) -> str:
    """ "U.S.A." is US, "U.K." is UK, "E.U." is EU, so a full stop never ends a sentence there."""
    t = re.sub(r"\bU\.\s?S\.(\s?A\b\.?)?(?=\W|$)|\bU\.S\b|\bU\.S\.A\b", "US", text or "")
    t = re.sub(r"\bU\.\s?K\b\.?", "UK", t)
    return re.sub(r"\bE\.\s?U\b\.?", "EU", t)


_WORD = {
    **{n: c for n, c in NAMES.items()},
    **_REGION_NAMES,
}
_BY_LENGTH = sorted(_WORD, key=len, reverse=True)
_PLACE_RX = re.compile(
    r"(?<![a-z])(new mexico|new england|new jersey|"
    + "|".join(re.escape(n).replace(r"\ ", r"[ -]") for n in _BY_LENGTH)
    + r")(?![a-z])"
)
_PEOPLE_RX = re.compile(
    r"(?<![a-z])(" + "|".join(sorted(map(re.escape, PEOPLE), key=len, reverse=True)) + r")(?![a-z])"
)
_CAPS_RX = re.compile(r"(?<![A-Za-z])(" + "|".join(_CAPS) + r")(?![A-Za-z])")


def named(text: str, *, people: bool = False) -> list[str]:
    """The countries and regions a text names, in order. With `people`, "Nigerian" counts too."""
    t = tidy(text)
    hits: list[tuple[int, str]] = []
    low = fold(t)
    for m in _PLACE_RX.finditer(low):
        name = _WORD.get(m.group(1).replace("-", " "))
        if name:
            hits.append((m.start(), name))
    for m in _CAPS_RX.finditer(t):
        hits.append((m.start(), _CAPS[m.group(1)]))
    if people:
        hits += [(m.start(), PEOPLE[m.group(1)]) for m in _PEOPLE_RX.finditer(low)]
    out: list[str] = []
    for _, name in sorted(hits):
        if name not in out:
            out.append(name)
    return out


def states(text: str) -> list[str]:
    low = fold(text)
    return [
        s
        for s in US_STATES
        if re.search(rf"(?<![a-z]){s}(?![a-z])", low)
        and not (s == "new york" and "new york city" in low)
        and not (s == "washington" and re.search(r"washington,? d\.?c", low))
        and not (s == "virginia" and "west virginia" in low)
    ]


def cities(text: str) -> list[str]:
    low = fold(text)
    return [c for c in CITIES if re.search(rf"(?<![a-z]){re.escape(c)}(?![a-z])", low)]


def where(text: str) -> list[str]:
    """The countries (or regions) a place or a job's location stands for: "Lagos, Nigeria", "Remote
    (US)", "Austin, TX", "London". The country itself first, then a US state, then a known city."""
    got = named(text)
    if got:
        return got
    if states(text) or re.search(r",\s*(" + "|".join(US_STATES.values()).upper() + r")\b", text):
        return ["united states"]
    out: list[str] = []
    for c in cities(text):
        if CITIES[c] not in out:
            out.append(CITIES[c])
    return out


def inside(place: str, holder: str) -> bool:
    """Is `place` the same as `holder`, or in it? ("germany" is in "european union")"""
    if place == holder:
        return True
    members = REGIONS.get(holder)
    if members is None:
        return False
    return REGIONS[place] <= members if place in REGIONS else place in members


def spoken(place: str) -> str:
    """The place as it is said in a sentence: "the United States", "Nigeria"."""
    small = {"and", "of", "the"}
    said = " ".join(w if w in small else w.capitalize() for w in place.split())
    the = {
        "united states", "united kingdom", "netherlands", "philippines", "united arab emirates",
        "european union", "european economic area", "schengen area", "middle east", "gulf",
        "americas", "democratic republic of the congo", "dominican republic",
    }  # fmt: skip
    if place == "emea":
        said = "EMEA"
    return f"the {said}" if place in the else said


def dialled(phone: str) -> str:
    """The country a phone number with a "+" belongs to, when its code is one country's alone."""
    digits = re.sub(r"\D", "", phone)
    if not phone.strip().startswith("+"):
        return ""
    for n in (3, 2, 1):
        hit = [c for c, d in DIAL.items() if d == digits[:n]]
        if hit:
            return hit[0] if len(hit) == 1 else ""
    return ""
