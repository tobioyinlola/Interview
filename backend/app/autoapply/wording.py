# ruff: noqa: E501 - the word tables are read as rows
"""The words forms use, in English, French, German, Spanish, Portuguese, Dutch and Italian: the
tables `meaning` reads questions with. All of it is matched against folded text (small letters, no
accents)."""

import re

# Words that change nothing: "Please enter your email address" is "email address".
FILLERS = frozenset(
    "your my please enter provide fill in what whats who whos s is are the a an primary personal required"
    " optional candidate applicant contact main current preferred best own"
    " votre vos ton ta quel quelle est ihre ihr ihren deine dein bitte ist wie lautet su tu cual es"
    " seu sua teu tua qual e uw je jouw wat il la le les el lo l suo tuo o".split()
)
# Whole labels, once the fillers are gone. The desktop app holds the same table (rules.js) and a
# test compares the two.
CONTACT: dict[str, str] = {
    phrase.replace("e mail", "email"): topic
    for topic, phrases in {
        "first_name": "first name,firstname,given name,given names,forename,first names,legal first name,legal given name,prenom,vorname,voornaam,first given name",
        "last_name": "last name,lastname,family name,surname,legal last name,legal family name,legal surname,nom de famille,nachname,familienname,apellido,apellidos,sobrenome,ultimo nome,apelido,achternaam,cognome,last family name,second name",
        "name": "name,full name,legal name,full legal name,complete name,legal full name,first and last name,name and surname,first name and surname,first name last name,nom,nom complet,nom et prenom,prenom et nom,prenom nom,nom prenom,vollstandiger name,voller name,vor und nachname,vorname und nachname,nombre,nombre completo,nombre y apellidos,nombre y apellido,nome,nome completo,nome cognome,nome sobrenome,naam,volledige naam,voor en achternaam",
        "email": "email,e mail,mail,email address,e mail address,emailaddress,email id,confirm email,confirm email address,confirm e mail address,re email,repeat email,verify email,verify email address,courriel,adresse e mail,adresse email,adresse mail,adresse courriel,adresse de courriel,adresse electronique,adresse de messagerie,e mail adresse,email adresse,mailadresse,emailadresse,correo,correo electronico,direccion de correo electronico,direccion de correo,direccion de email,endereco de email,endereco de mail,endereco email,correio eletronico,e mailadres,emailadres,mailadres,indirizzo email,indirizzo mail,indirizzo e mail,indirizzo di posta elettronica,posta elettronica",
        "phone": "phone,phone number,phone no,mobile,mobile no,mobile number,mobile phone,mobile phone number,telephone,telephone number,tel,tel no,cell,cell number,cell phone,cell phone number,cellphone,cellphone number,number to reach you,phone number to reach you,number to reach you on,number,telefon,telefonnummer,handynummer,handy,mobilnummer,mobiltelefon,mobil,rufnummer,numero de telephone,telephone portable,telephone mobile,portable,numero de portable,numero de mobile,telefono,numero de telefono,telefono movil,movil,numero de movil,celular,numero de celular,telefono celular,telemovel,numero de telemovel,telefone,numero de telefone,numero telefone,telefone celular,telefoon,telefoonnummer,mobiel,mobiel nummer,mobiele nummer,mobiele telefoon,cellulare,numero di telefono,numero di cellulare,numero cellulare,telefono cellulare",
        "current_company": "company,employer,org,company name,employer name,name of employer,name of company,most recent company,most recent employer,or most recent company,or most recent employer,company or most recent company,most recent company name,or last employer,or last company,or previous employer,or previous company,previous employer,latest employer,company employer,entreprise actuelle,employeur actuel,aktueller arbeitgeber,derzeitiger arbeitgeber,aktuelles unternehmen,arbeitgeber,empresa actual,empresa atual,empregador atual,huidige werkgever,huidig bedrijf,azienda attuale,datore di lavoro attuale",
        "country": "country,country of residence,residence country,country residence,home country,country where you live,pays,pays de residence,land,wohnsitzland,land des wohnsitzes,pais,pais de residencia,paese,paese di residenza,land van verblijf,woonland",
        "location": "location,home location,city and country,city country,city state country,city state,city and state,city state province,where you based,where you located,where do you live,where you currently based,where you currently located,where do you currently live,where you currently live,where you based currently,where you living,where do you reside,place of residence,residence,address,home address,localisation,lieu de residence,ou habitez vous,standort,wo wohnen sie,ubicacion,lugar de residencia,donde vives,localizacao,onde mora,locatie,waar woon,localita,luogo di residenza,dove vivi",
    }.items()
    for phrase in phrases.split(",")
}
# Topics only the server knows (the desktop app asks for them with the question)
MORE_BOXES: dict[str, str] = {
    phrase: topic
    for topic, phrases in {
        "middle_name": "middle name,middle names,middle initial",
        "preferred_name": "nickname,known as,name you go by,rufname",
        "city": "city,town,city town,town city,city of residence,home city,which city do you live,ville,stadt,wohnort,ort,ciudad,cidade,stad,woonplaats,plaats,citta",
        "state": "state,province,state province,state region,province state,state of residence,county,region,bundesland,provincia,estado,provincie",
        "postcode": "postcode,post code,zip,zip code,zipcode,postal code,zip postal code,zip or postal code,plz,postleitzahl,code postal,codigo postal,cep,cap",
        "street_address": "street,street address,address line 1,address line 2,address 1,address 2,postal address,mailing address,full address,rue,adresse postale,adresse,strasse,anschrift,direccion,endereco,adres,indirizzo",
        "phone_country": "country code,phone country code,country phone code,dial code,dialing code,dialling code,international code,landesvorwahl,indicatif",
        "phone_type": "phone type,phone device type,type of phone,device type",
        "current_title": "job title,title of current role,title,position title,role title,job title position,most recent job title,or most recent job title,or more recent job title,or previous job title,or last job title,most recent title,most recent position,your current position,position currently held,most recent role,intitule du poste actuel,poste actuel,aktuelle position,puesto actual,cargo atual,huidige functie,posizione attuale",
    }.items()
    for phrase in phrases.split(",")
}
LINK_WORDS = frozenset(
    "url urls link links profile page account address to web profil perfil de profiel profilo lien"
    " enlace del por public if you have one any applicable a and or other account etc professional online https www com http".split()
)
SITE_WORDS = frozenset("website portfolio webseite webpage homepage site sito sitio blog".split())
SYSTEM_FIELDS = {
    "_systemfield_name": "name",
    "_systemfield_email": "email",
    "_systemfield_location": "location",
}
KEYS = (
    ("first_name", r"first.?name|given.?name|fname"),
    ("last_name", r"last.?name|family.?name|surname|lname"),
    ("email", r"e-?mail(.?address)?"),
    ("phone", r"phone(.?number)?|mobile(.?number)?|telephone"),
    ("linkedin", r"(urls?.?)?linked.?in\]?(.?(url|profile))?"),
    ("github", r"(urls?.?)?github\]?(.?(url|profile))?"),
    ("website", r"website|portfolio"),
)
AUTOCOMPLETE = {
    "given-name": "first_name", "family-name": "last_name", "name": "name", "email": "email",
    "tel": "phone", "tel-national": "phone", "organization": "current_company",
    "organization-title": "current_title", "country-name": "country", "country": "country",
    "address-level2": "city", "address-level1": "state", "postal-code": "postcode",
    "street-address": "street_address", "address-line1": "street_address",
    "tel-country-code": "phone_country",
}  # fmt: skip

# "If yes, please explain" says nothing on its own
FOLLOW = re.compile(
    r"^\W*(if (so|yes|no|not|applicable|other|you (answered|selected|said|chose|have answered)|any|the answer)\b"
    r"|if (you|your)\b.*\b(please|specify|explain|describe|list|provide|indicate|detail|what|which|when|write|enter)"
    r"|please (explain|specify|elaborate|give details|provide details|describe further)\W*$|(details|explain|specify|other)\W*$"
    r"|si (oui|non|es asi|sim)\b|wenn (ja|nein)|falls (ja|nein)|se (sim|si|no)\b|zo ja\b)",
)

# ------------------------------------------------------------------------ who it is about

_PERSONAL = r"(name|names|e-?mail|phone|mobile|telephone|number|contact|address|title|company|relationship|position|details|employer|occupation|linkedin|job)"
_WHO = (
    r"(referee|references?|emergency contacts?|next of kin|manager|supervisor|line manager|boss|spouse|"
    r"partner|husband|wife|mother|father|parent|guardian|recruiter|agency|agent|consultant|referrer|"
    r"hiring manager|interviewer|teacher|professor|employee|colleague|friend|dependent|beneficiary|"
    r"personne de contact|contact d'urgence|notfallkontakt|referenz(en|person)?|contacto de emergencia|"
    r"noodcontact|contatto di emergenza|contato de emergencia|vorgesetzte[rn]?|"
    r"school|university|employer|former employer|previous employer|company)"
)
OTHER = re.compile(
    rf"\b{_WHO}('s|s'|s)?\s+(full |first |last |work |business |contact |primary |direct )*{_PERSONAL}\b"
    rf"|\b{_PERSONAL}\b[^?.]{{0,30}}\b(of|for|du|de|del|der|des|van|di|della|do|da)\s+(your |the |an? |previous |former |current |last |direct |line |votre |la |le |el |tu |su |ihres |ihrer |il |uw )*{_WHO}\b"
    r"|\bwho (referred|recommended) you\b|\breferred by\b|\breferral('s)? (name|e-?mail)|\breferrer\b|\bname of (the )?referral\b"
    r"|\bemergency contact\b|\bnext of kin\b|\bnotfallkontakt(s|es)?\b|\breferences? \d\b|\bcontact d'urgence\b|\bname of (the )?(person|employee|referrer)\b"
)
NOT_OTHER = re.compile(
    r"\b(reference|requisition|referral) (number|code|id|no)\b|\bjob reference\b|\bcompany name\b|\bemployer name\b"
    r"|\bname of (your )?(current |most recent )?(company|employer)\b|\bemployer( name)?$|\bcurrent (company|employer|title)\b"
    r"|\bnotice period\b|\bdate\b|\bcontact your\b"
)
SECTION_OTHER = re.compile(
    r"\breferences?\b|referee|emergency|next of kin|\breferral|\bagency\b|recruiter|guardian|beneficiar|\b(company|employer) (details|information)"
    r"|dependants?|dependents?|referenz|notfall|urgence|emergencia|noodcontact|emergenza|spouse"
)
# what is wanted next is no part of the history, though it often stands right below it
PAY_WANTED = re.compile(
    r"\b(desired|expected) (annual |yearly |base )?(salary|pay|compensation)"
    r"|\b(salary|pay|compensation) (expectation|requirement)"
)
SECTION_WORK = re.compile(
    r"work (experience|history)|employment|professional experience|previous (job|role|employer|position)"
    r"|career history|^\W*(experience|jobs?|positions?)( \d+)?\W*$|berufserfahrung|experiences? professionnelles?"
    r"|experiencia (laboral|profesional|profissional)|werkervaring|esperienz[ae]"
)
SECTION_SCHOOL = re.compile(
    r"\beducation|academic|\bschools?\b|universit|qualifications|\bformation\b|ausbildung|bildungs|formacion|formacao|opleiding|istruzione|\bstudies\b"
)
SECTION_EEO = re.compile(
    r"equal (employment )?opportunit|voluntary|self[- ]identif|diversity|demographic|\beeoc?\b"
)
# Names some systems give the boxes of a list of schools or jobs
KEY_SCHOOL = re.compile(
    r"^(school|degree|discipline|(start|end)[-_](date[-_])?(month|year))--?\d+$|education"
)
KEY_WORK = re.compile(
    r"^(company-name|title|(start|end)-date-(month|year))-\d+$|employment[-_\[.]|work[-_]?(experience|history)[-_\[.]"
)

# --------------------------------------------------------------- agreement and declarations

AGREE = re.compile(
    r"\b(i |we )?(hereby )?(agree|consent|acknowledge|accept|certify|confirm|attest|declare|(?<!you )understand|have read|authori[sz]e|affirm|warrant)\b"
    r"|j'accepte|j'ai lu|je (consens|certifie|confirme|declare|reconnais)|ich (stimme|akzeptiere|habe|bestatige|willige|erklare|bin (damit )?einverstanden)|einverstanden|stimme zu"
    r"|\bacepto|he leido|consiento|\baceito|concordo|\bli e\b|akkoord|ik ga|toestemming|accetto|acconsento|ho letto|autorizzo|dichiaro|declaro|certifico|autorizo"
)
TRUTH = re.compile(
    r"\b(information|details|answers?|statements?|responses?|application|everything|particulars|data|all (of )?(the )?(above|foregoing))\b.{0,140}\b(true|accurate|correct|complete|truthful|truthfully|exact)\b"
    r"|\b(true|accurate|correct|complete)\b.{0,60}\b(information|statements?|answers?|application)\b"
    r"|\b(false|misleading|misrepresent|omission)\w*|(angaben|informationen).{0,80}(richtig|wahr|vollstandig|korrekt)"
    r"|informations?.{0,80}(exactes?|veridiques?|correctes?)|informac.{0,80}(veraz|veridic|correct|verdadeir|exact)|informazioni.{0,80}(verit|corrett|esatt)|gegevens.{0,60}(juist|waarheid|correct)"
)
POLICY = re.compile(
    r"privacy|\bgdpr\b|data (protection|processing|policy)|(process|handl|stor|collect|us)(e|es|ed|ing) (of )?(my|your) (personal )?(data|information|details)"
    r"|personal (data|information)|terms (and|&) conditions|terms of (use|service|application)|\b(the|our|these|your|to|following|site|website) terms\b|^\W*terms\W*$|\bt&cs?\b|candidate (notice|policy)|applicant (notice|statement|policy)|cookie policy"
    r"|datenschutz|verarbeitung .*daten|nutzungsbedingungen|\bagb\b|confidentialite|donnees (personnelles|a caractere)|traitement de (mes|vos) donnees|conditions (generales|d'utilisation)|\brgpd\b"
    r"|privacidad|proteccion de datos|tratamiento de (mis|sus|los) datos|privacidade|protecao de dados|tratamento d(e|os) (meus )?dados|\blgpd\b|privacybeleid|privacyverklaring|\bavg\b|persoonsgegevens|dati personali|trattamento dei"
)
EXTRA = re.compile(  # agreed to nowhere by turning Auto-Apply on
    r"marketing|newsletter|promotion|\bsms\b|text messag|\btexts?\b|whatsapp|talent (pool|community|network|bank|database)|future (job|role|vacanc|opportunit|position|opening|employment|consider|recruit)"
    r"|job alerts?|other (roles|vacanc|opportunit|positions)|\bevents?\b|updates|background (check|screen|investigation)|credit (check|report)|drug|polygraph|arbitrat|non-?compet|non-?solicit|share my|\balerts?\b|stay (in touch|up to date)|contact (my|your) (current|former|previous|present|employer|referee|reference)"
    r"|references?\b|at[- ]will|waive|salary|deduct|relocat|medical|photograph|video record|record(ed|ing)\b|third part(y|ies)|(keep|retain|retention|hold|store)\b.{0,60}\b(on file|for (up to )?\d+|\d+ (additional |more )?(months|years))|years? after"
    r"|vivier|talentpool|bewerberpool|kunftige|futures? (offres|opportunites)|bolsa de|banco de talentos|futuras? (oferta|vaga|oportunidad)|toekomstige|future opportunita|werbe|boletin|infolettre|nieuwsbrief"
)
FACT = re.compile(  # "I have a licence", "that I am 18": a statement of fact, not an agreement
    r"\bi (?!(agree|consent|acknowledge|accept|certify|confirm|attest|declare|understand|authori[sz]e|affirm|warrant|hereby|also|further|voluntarily|expressly|have (carefully )?(read|reviewed|understood|given|provided|supplied|submitted|entered|been informed|answered|completed|made)"
    r"|(have )?(provide|provided|submit|submitted|supply|supplied|give|given|gave|enter|entered|make|made|answered)|am (aware|applying|submitting|providing|consenting|giving|agreeing|the (person|applicant) (named|submitting))|may|can (withdraw|request|ask|revoke)|will be (disqualified|rejected|dismissed)|do (agree|consent|so)|want to apply|wish to apply)\b)\w+"
    r"|\bi('ve| have) (never|not|always|also (?!read))\b|\bi'm (?!aware)|\bi (hold|possess|own|speak|live|meet)\b|\bmeet the (requirements|criteria|minimum)"
    r"|legally|right to work|authori[sz]ed to|eligible|sponsor|\bvisa\b|citizen|clearance|criminal|convict|felony|licen[cs]e|\bdegree\b|\d+\+? years|over (the age|1[68])|1[68] years"
    r"|\bich (bin (?!(damit )?einverstanden|mir bewusst)|besitze|verfuge)|\bje (suis (?!d'accord|informe|conscient)|possede|dispose|parle)|\b(tengo|soy|poseo|cuento con|possuo|\bsou\b|tenho (?!conhecimento|ciencia)|sono (?!consapevole|informat|d'accord)|possiedo|parlo)\b|\bik (ben (?!akkoord|me ervan)|bezit|spreek)"
)

# ------------------------------------------------------------------- the right to work

SPONSOR = re.compile(
    r"\bsponsor(ship|ed|ing)?\b"
    r"|\b(need|needs|needing|requir(e|es|ing)|necessary)\b.{0,40}\b(visas?|(work|residence) permits?|work authori[sz]ation|permission to work|immigration[ -](related )?(support|assistance))\b"
    r"|visa (support|assistance|required)|immigration (support|assistance|case)"
    r"|(benotig|brauch|erforder).{0,60}(visum|sponsor|arbeitserlaubnis|aufenthalts)|(visum|arbeitserlaubnis|sponsoring).{0,40}(benotig|brauch|erforder)"
    r"|(besoin|necessit|requier).{0,60}(visa|parrainage|sponsor|permis de travail|autorisation de travail)"
    r"|(necesit|requier).{0,60}(visad?o?|patrocinio|sponsor|permiso de trabajo)|(precis|necessit).{0,60}(visto|patrocinio|sponsor|autorizacao de trabalho)"
    r"|(nodig|heb je|heeft u|vereis).{0,60}(visum|sponsor|werkvergunning)|(visum|sponsor\w*|werkvergunning)\b.{0,30}nodig|(bisogno|necessit|richied).{0,60}(visto|sponsor|permesso di lavoro)"
    r"|patrocinio|parrainage"
)
NOT_SPONSOR = re.compile(
    r"executive sponsor|\bsponsors\b(?! visa)|\bevent|clinical|sports|sponsorship (deal|sales|revenue|partner|package)|experience (with|in|managing|of).{0,30}sponsor|project sponsor|study sponsor"
)
AUTHORISED = re.compile(
    r"\b(authori[sz]ed|eligible|eligibility|permitted|entitled|entitlement|permission|legal right|legally able|legally allowed|legally|right)\b.{0,30}\b(work|working|employ(ed|ment)?|take up)\b"
    r"|\bright[- ]to[- ]work\b|\bwork(ing)?( and residency| or residency)? (authori[sz]ation|eligibility|permission|rights?)\b|\bemployment (authori[sz]ation|eligibility)\b|\bauthori[sz]ation to work\b"
    r"|\b(possess|have|hold)\b.{0,40}\bvalid (work |residency )?authori[sz]ation\b"
    r"|\b(can|could|able|allowed)\b.{0,20}\bwork\b.{0,60}\b(without|legally)\b"
    r"|autorisee?s? a travailler|droit de travailler|autorisation de travail|permis de travail|arbeitserlaubnis|arbeitsberechtigung|arbeitsgenehmigung|berechtigt.{0,60}arbeiten|arbeiten durfen|(recht|erlaubnis).{0,50}arbeiten|durfen.{0,60}arbeiten"
    r"|permiso (de|para) trabaj|autorizad[oa]s? (legalmente )?(para|a) trabaj|derecho a trabajar|autoriza(cao|do|da) (legal(mente)? )?(de|para|a) trabalh|direito (a|de) trabalhar|permissao de trabalho"
    r"|werkvergunning|(gerechtigd|recht|bevoegd|toegestaan).{0,60}(werken)|mag (je|u).{0,30}werken|autorizzat[oa] a lavorare|permesso di lavoro|diritto (di|al|a) lavor"
)
PERMIT = re.compile(
    r"\b(have|hold|holding|possess|current|valid)\b.{0,30}\b(visa|work permit|residence permit|permit)\b|arbeitserlaubnis|permis de travail|permiso de trabajo|permissao de trabalho|werkvergunning|permesso di lavoro"
)
VISA_STATUS = re.compile(
    r"\bvisa (status|type|category|class)(?!.{0,40}\b(now|future|country))|(type|kind|status) of (work )?(visa|permit|authori[sz]ation)|(which|what)\b.{0,20}\b(visa|work permit)|permit (type|number|status)|immigration status"
    r"|\b(visa|permit|authori[sz]ation)\b.{0,30}\bexpir|\bexpir\w*\b.{0,30}\b(visa|permit|authori[sz]ation)|work (authori[sz]ation|eligibility) status|basis of your right to work|aufenthaltsstatus|aufenthaltstitel|titre de sejour"
)
WITHOUT = re.compile(
    r"\bwithout\b(\W+\w+){0,6}?\W+(sponsor|visa|permit|restriction|assistance|support)|\b(don'?t|do not|not|never|no longer|won'?t|will not|no|isn'?t)\b(\W+(?!or\b|if\b)\w+){0,4}?\W+(sponsor|visas?\b|permit)"
    r"|(ohne|sans|sin|sem|zonder|senza)\b(\W+\w+){0,5}?\W+(visum|visa|visado|visto|sponsor|parrainage|patrocinio|werkvergunning|arbeitserlaubnis|permis|permiso|permesso)"
    r"|(kein|keine|keinen|pas|geen)\b(\W+\w+){0,4}?\W+(visum|visa|sponsor|parrainage|werkvergunning|arbeitserlaubnis)"
)
NO_SPONSOR = re.compile(  # the employer speaking of itself: "We cannot sponsor visas"
    r"\b(we|company|role|position|job|employer|sponsorship|firm|team|vacancy|opportunity)\b[^?]{0,60}\b(not|unable|cannot|can't|won't|isn't|doesn't|no)\b[^?]{0,60}\b(sponsor|visas?|immigration|allowed|available|provided|offered)"
    r"|\bno (visa )?sponsorship\b"
)
RESIDENCE = re.compile(
    r"\b(country|location|place|state|region)\b.{0,12}\b(of (current )?residence|(in |with )?(where|which) you (currently )?(live|reside|are (based|located|living|residing))|you (currently )?(live|reside|are (based|located|living)) in)\b|\bcurrent (country|location)\b|\bwhere you (currently )?(live|reside)\b|\bto remain in\b"
)
EARLIER = re.compile(
    r"\b(previous|prior|above|earlier|last) (response|question|answer|selection)|(location|country|countries|place|option)\w*(\(s\))? (you )?(have )?(selected|chosen|indicated|listed)|\b(selected|chosen|indicated) (above|earlier|previously)"
)
CITIZEN = r"\bcitizen(s|ship)?\b|\b(eu|eea) nationals?\b|\bnationalit(y|ies)\b|\bnational of\b|permanent residen(t|ce|cy)|green card|\bus persons?\b|\bpassports? (country|holder)|\b(hold|have|which|what)\b.{0,30}\bpassport\b(?! number)|settled status|indefinite leave|staatsangehorigkeit|staatsburger|nationalite|citoyen|ciudadan|nacionalidad|nacionalidade|cidada(o|nia)|nationaliteit|staatsburgerschap|cittadinan|nazionalita"

# ------------------------------------------------------------------------- everything else

# A question about past work that only happens to use one of the words below
EXPERIENCE = re.compile(
    r"\bexperiences? (with|in|of|working|managing|using|leading|as)|worked with|working with|\bdescribe|tell us|\bexplain|give (us )?an example|how (have|would|do) you\b(?!.{0,20}(hear|find|learn|identify))|programmes?\b|programs?\b|passionate|\bwhy\b"
)
EEO_NOT = re.compile(  # about work, though it uses one of these words
    r"\bexperiences? (with|in|of|working|managing|using|leading|as)|work(ed|ing) with|tell us|\bexplain|give (us )?an example|programmes?\b|programs?\b|passionate|\bwhy\b|marathon|race condition|\bhow (have|do) you (ensure|promote|support|improve)"
)
MARKETING = re.compile(
    r"marketing|newsletter|promotion|\bsms\b|text messag|\btexts\b|whatsapp|talent (pool|community|network|bank|database)|future (job|role|vacanc|opportunit|position|opening|employment|consider|recruit)|(job|\breceive).{0,12} alerts?|\bevents\b|updates|stay (in touch|up to date)|other (roles|vacanc|opportunit|positions)|share my|vivier|talentpool|bewerberpool|kunftige|banco de talentos|bolsa de|futuras? (oferta|vaga|oportunidad)|toekomstige|boletin|infolettre|nieuwsbrief"
)
MARKETING_ASK = re.compile(
    r"\b(contact|e-?mail|keep|notify|send|text|inform) me\b|\breceive\b|\bopt[- ]in\b|would you like|\bsubscribe|\bjoin\b|interested in|\bshare my|\bstay |stimme zu|einverstanden|j'accepte|acepto|aceito|accetto"
)
RULES: tuple[tuple[str, re.Pattern[str]], ...] = tuple(
    (topic, re.compile(rx))
    for topic, rx in (
        ("signature", r"\b(e-?|electronic |digital |your )?signature\b|\bsign (here|below|your name)|type your (full |legal )*name (to|as|below)|electronically sign|\binitials\b|unterschrift|\bfirma (digital|del)|assinatura|handtekening"),
        ("contact_employer", r"\b(may|can|could) we contact\b|permission to contact"),
        ("background_check", r"background (check|screen|investigation|verification)|\bdbs\b|credit check|drug (test|screen)|police (check|certificate|clearance)|reference check|pre-?employment screening|fuhrungszeugnis"),
        ("non_compete", r"non-?compete|non-?solicit|restrictive covenant|bound by (an?|any) (agreement|contract)|agreements? with .*employer|(agreement|contract|obligation|covenant)s?\b.{0,80}(restrict|prevent|limit|prohibit)"),
        ("dismissed", r"\b(dismissed|fired|terminated (from|for)|disciplin(ary|ed)|asked to resign|eligible for rehire)\b"),
        ("criminal_record", r"\bcriminal\b|convict(ed|ion)|\bfelon(y|ies)\b|misdemeanou?r|\bunspent\b|pleaded guilty|vorstraf|vorbestraft|casier judiciaire|antecedentes|strafblad|precedenti penali|condamnation"),
        ("security_clearance", r"(security|government|secret|sc|dv|sci|ts|nato|active|vetting)\b.{0,20}\bclearances?\b|\bclearance (level|status)|security[- ]cleared|top secret|sicherheitsuberprufung|sicherheitsfreigabe"),
        ("citizenship", CITIZEN),
        ("birth_country", r"(country|place|city) of birth|where were you born|geburtsort|lieu de naissance|lugar de nacimiento"),
        ("date_of_birth", r"date of birth|\bbirth ?date\b|\bdob\b|\bbirthday\b|geburtsdatum|date de naissance|fecha de nacimiento|data de nascimento|geboortedatum|data di nascita"),
        ("age_over", r"\b(at least|over|above|minimum age|older than)\b.{0,20}\b(1[4-9]|2[015])\b(?!\s*(people|direct|reports|%|employees|engineers|clients))(?!.*experience)|\b(1[4-9]|2[015])\b (years? (old|of age)|or (older|over|above))|legal working age|age of majority|volljahrig"),
        ("driving_licence", r"\bdriv(ing|er'?s?|ers)\b.{0,12}\blicen[cs]e|licen[cs]ed? to drive|fuhrerschein|permis (de conduire|b\b)|(carnet|permiso|licencia) de conducir|carta de conducao|carteira de motorista|\bcnh\b|rijbewijs|patente( di guida)?\b"),
        ("vehicle", r"(own|access to|reliable|have a) .{0,20}(car|vehicle|transport(ation)?)\b"),
        ("health", r"\b(accommodations?|adjustments?)\b(?! (manager|booking))|medical (condition|history|exam)|health (condition|problem|issue|declaration)|physically (able|capable|perform)|lift (up to )?\d+|\ballerg|\bpregnan|vaccinat|covid"),
        ("relocation_help", r"relocation (assistance|support|package|bonus|costs?|expenses|help)|(relocat).{0,40}(own (expense|cost)|expense)"),
        ("relocate", r"\brelocat|\bmove to\b.{0,40}\b(for|if|role|job|city|country)|willing to move|open to moving|umzug|umziehen|umzuziehen|demenag|mobilite geographique|reubic|trasladar|mudar-se|disponibilidade para mudanca|verhuiz|trasferir"),
        ("travel", r"(willing|able|open|happy|comfortable|available|ready|can you|prepared)\b.{0,30}\btravel(l?ing)?\b|\btravel (up to|requirement|for work)|reisebereitschaft|deplacements"),
        ("onsite", r"\b(commut\w*|on-?site|in[- ]office|in the office|from (the|our) .{0,30}(office|hub)|hybrid|days (a|per) week|days in the office|work remotely|work from home|remote work|fully remote|in[- ]person)\b"),
        ("current_salary", r"(current|present|existing|last|previous|most recent|aktuelles|actuel|actual|atual|huidig|attuale)\w*\b.{0,30}\b(salary|compensation|pay|ctc|wage|remuneration|package|gehalt|salaire|salario|salaris|retribuzione|ral)\b|\b(salary|compensation|ctc) (history|currently)|(salaire|salario|gehalt|ral|retribuzione) (actuel|actual|atual|attuale)|how much (do you|are you) (currently )?(earn|make|paid|paying)"),
        ("salary_ok", r"(accept|happy|comfortable|ok|okay|agree|work|aligned?|align|suit|acceptable|within|meet|fit)\b.{0,70}\b(salary|compensation|pay|budget|rate|range)\b.{0,60}\d|\b(salary|budget|compensation|pay|rate|range|role pays)\b.{0,60}\d.{0,80}\b(accept|happy|comfortable|ok|okay|work for you|aligned?|align|suit|meet|fit)"),
        ("salary_expectation", r"\b(salary|compensation|pay|remuneration|wage|ctc|package|rate|earnings|income)\b.{0,40}\b(expect\w*|requirements?|range|target\w*|desire\w*|looking|seeking|hoping|minimum|goals?|ambition|preferences?|want|would you|do you)\b"
            r"|\b(expect(ed)?|desired?|target|minimum|preferred|required|ideal|hoped|requested|what)\b.{0,40}\b(salary|compensation|pay|remuneration|wage|ctc|package|day rate|hourly rate|daily rate|rate)\b|^\W*(annual |base |gross |yearly |monthly )*(salary|compensation|remuneration)\W*(\(.*)?$"
            r"|gehaltsvorstellung|gehaltswunsch|wunschgehalt|gehaltserwartung|pretentions? salariale|(salaire|remuneration) (souhaite|attendu)|(expectativa|pretension|aspiracion)(es|s)? salarial|pretensa?o(es)? salarial|expectativa salarial|salariswens|salarisindicatie|salarisverwachting|gewenst salaris|(aspettativ[ae]|richiesta) (retributiv|economic)|ral desiderata|retribuzione desiderata"),
        ("history_start", r"when did you (start|join|begin)"),
        ("notice_period", r"\bearliest\b.{0,30}\bstart\b|\bnotice (period|do you|are you required|must you|required|you|needed)|\b(how soon|how quickly|when|what date|from when|earliest)\b.{0,50}\b(start|join|available|begin|commence)\b|\bavailable (to start|to join|from|start)|^\W*(your |date of |date )?availab(ility|le)( date| to start)?\W*$|availability to (start|join)|\b(earliest|desired|preferred|possible|available|expected|target|anticipated|proposed|ideal|potential|latest)\b.{0,12}\b(start|joining)( date)?\b"
            r"|(able|available|can you|ready)\b.{0,15}\b(start|join|begin)\b.{0,30}\b(within|by|on|in|immediately|from)\b|kundigungsfrist|(fruhest\w*|moglich\w*).{0,20}(eintritt|start|beginn)|eintrittsdatum|eintrittstermin|startdatum|verfugbar (ab|sofort)|preavis|date (de debut|d'entree|de disponibilite)|disponibilite|fecha de (incorporacion|inicio)|preaviso|disponibilidad|plazo de preaviso|data (de|di) inicio|data di inizio|aviso previo|disponibilidade|opzegtermijn|beschikbaar|preavviso|disponibilita"),
        ("referred", r"\b(referred|recommended you|refer you|referral)\b"),
        ("worked_here", r"\b(ever|previously|currently|before|formerly|already|former|past)\b.{0,40}\b(work(ed|ing)?|employ(ed|ee|ment)?|intern(ed)?)\b.{0,30}\b(for|by|at|with|of)\b|\b(former|current|previous|past)\b( or (former|current|previous|past))? ([\w'-]+ ){0,4}?(employee|staff member)\b|\bbeen employed\b.{0,30}\b(by|at|with)\b|\bcurrently an? ([\w'-]+ ){1,3}employee\b|have you worked (for|at) (us|our|this|the) ?"),
        ("schedule", r"\b(weekends?|night ?shifts?|shift work|shifts?|overtime|on[- ]call|bank holidays|evenings)\b|(full|part)[- ]time or|hours (per|a) week (can|are|would)|(work|available).{0,30}(hours|time ?zone)|time ?zone"),
        ("relative_here", r"\b(relatives?|related to|family members?|spouse|friends? or family|know any(one|body)|know any\b.{0,40}\b(staff|employees?|who works?)|personal relationship|conflicts? of interest)\b"),
        ("applied_before", r"\b(applied|interviewed|application|applying)\b.{0,50}\b(before|previously|in the (past|last)|past)\b|\b(previously|ever|already)\b.{0,20}\b(applied|interviewed)\b"),
        ("how_heard", r"\b(how|where)\b.{0,20}\b(hear|heard|find|found|learn|learned|discover|come across|know)\b.{0,50}\b(us|this|job|role|position|opportunity|vacancy|opening|company|about|posting)\b|hear about|^\W*(source|application source|referral source)\W*$|did you (hear|find).{0,40}\b(on|through|via)\b|\bhow did you (hear|find|learn)"
            r"|wie (haben sie|hast du|bist du|sind sie).{0,40}(erfahren|aufmerksam|gefunden)|comment avez[- ]vous.{0,30}(connu|entendu|trouve|decouvert)|como (nos |te |se )?(conocio|conociste|entero|enteraste|supo|ficou sabendo|soube|conheceu)|hoe (heb je|heeft u|ben je).{0,40}(gehoord|gevonden|terecht)|come (hai|ha) (saputo|conosciuto|trovato)"),
        ("salutation", r"^\W*(salutation|prefix|mr/? ?mrs|title \(?mr.*|anrede|civilite|tratamiento|aanhef|titolo)\W*$"),
        ("references", r"\b(provide|list|names? of|supply|have)\b.{0,30}\breferences?\b(?! number)|^\W*references\W*$"),
        ("job_reference", r"\b(job|requisition|vacancy|posting|reference|referral)\b ?(reference|id|number|code|no)\b"),
        ("preferred_location", r"\b(prefer|preferred|desired|which|what)\w*\b.{0,30}\b(locations?|offices?|city|cities|work location|hub)\b|location(s)? (are you|you are) (interested|applying)|office location"),
    )
)  # fmt: skip
# Only the person can say, and an answer kept for a question that sounds alike would be a wrong one:
# "discharged dishonourably" is not "are you a veteran", "renounced citizenship" is not "citizen of"
SOLEMN = re.compile(
    r"dishono(u)?rabl|\brenounc|fugitive|\balien\b|unlawful user|addicted|controlled substance|narcotic"
    r"|mental (defective|institution|incompeten)|adjudicated|restraining|court order|prohibited possessor"
    r"|deemed export|export licen[cs]e"
)
# "Tell us about a savings product you owned...": a story to write, whatever words it uses
STORY = re.compile(
    r"^\W*(please )?(tell us (more )?about|describe|walk us through|share|give (us )?an example of|explain)\W+(briefly )?"
    r"(a|an|one|two|the last|the most|your most)\b(?!.{0,25}\b(salary|compensation|pay|visa|sponsor\w*|notice))"
)
KEEPS_DATA = re.compile(
    r"\b(data (collection|processing|retention)|consent period|contact (you|me) (for|about) (job|future|other))\b"
)
EEO_RULES = tuple(
    (topic, re.compile(rx))
    for topic, rx in (
        ("eeo_transgender", r"\btransgender|\btrans\b|sex (as )?(registered|assigned)"),
        ("eeo_pronouns", r"\bpronouns?\b|^\W*(he/him|she/her|they/them)\W*$"),
        ("eeo_orientation", r"sexual orientation|lgbt|sexuality|sexuelle orientierung|orientation sexuelle|orientacion sexual"),
        ("eeo_gender", r"\bgender\b|^\W*sex\W*$|\byour sex\b|geschlecht|^\W*(genre|sexe|genero|geslacht|sesso)\W*$"),
        ("eeo_race", r"\brace\b(?! condition)|\braces\b|ethnic|person of colou?r|hispanic|latin[oax]\b|\bracial|ethnie|etnia"),
        ("eeo_veteran", r"\bveterans?\b|armed forces|military (service|status)|served in the"),
        ("eeo_disability", r"disabilit|\bdisabled\b|neurodiver|long[- ]term (health )?condition|behinderung|handicap|discapacidad|deficiencia|beperking|disabilita"),
        ("eeo_religion", r"\breligio|\bfaith\b|belief system"),
        ("eeo_marital", r"marital status|civil partnership|caring responsibilit|\bcarer\b|children do you have|familienstand|estado civil|situation familiale"),
        ("eeo_age", r"\byour (current )?age\b|\bage (range|group|bracket|band)|how old are you|what age are you|^\W*age\W*$"),
        ("eeo_background", r"socio-?economic|first[- ]generation|parental occupation|occupation of (the )?(main|highest)|free school meals|type of (secondary )?school|household earner"),
    )
)  # fmt: skip

_LANGUAGES = (
    "english french german spanish portuguese dutch italian arabic mandarin chinese cantonese japanese korean"
    " russian polish swedish norwegian danish finnish turkish greek hebrew hindi urdu bengali yoruba igbo"
    " hausa swahili amharic romanian hungarian czech ukrainian vietnamese thai indonesian malay tagalog afrikaans"
).split()
LANGUAGES = {
    **{x: x for x in _LANGUAGES},
    "englisch": "english", "deutsch": "german", "franzosisch": "french", "spanisch": "spanish",
    "anglais": "english", "allemand": "german", "francais": "french", "espagnol": "spanish",
    "neerlandais": "dutch", "italien": "italian", "ingles": "english", "aleman": "german",
    "alemao": "german", "frances": "french", "espanol": "spanish", "espanhol": "spanish",
    "portugues": "portuguese", "engels": "english", "duits": "german", "frans": "french",
    "nederlands": "dutch", "spaans": "spanish", "inglese": "english", "tedesco": "german",
    "francese": "french", "spagnolo": "spanish", "italiano": "italian",
}  # fmt: skip
LANGUAGE = re.compile(r"\b(" + "|".join(sorted(LANGUAGES, key=len, reverse=True)) + r")\b")
LANGUAGE_ASK = re.compile(
    r"\bspeak|\bfluen|bilingual|proficien|\blevel\b|\blanguages?\b|native|\bcefr\b|\bread and write|knowledge of|written and (spoken|verbal)|business level|conversational|\b[abc][12]\b"
    r"|kenntnisse|sprach|niveau|\bnivel\b|parlez|parla|habla|\bfala|spreek|livello|langue|idioma|\btaal"
)

DEGREE_ASK = re.compile(
    r"\b(highest|level of|education(al)? level|attained|completed)\b.{0,40}\b(education|degree|qualification|study|schooling)|^\W*(education|degree|degree (level|type|obtained)|qualification)\W*$|education(al)? (level|background|attainment)"
    r"|\b(have|hold|holding|possess|completed|obtained|earned|got)\b.{0,40}\b(degree|bachelor|master'?s?\b(?!ed)|phd|doctorate|diploma|bsc|msc|mba)\b|(hochster|schul|bildungs)\w*\s?\w*abschluss|niveau d'etudes|diplome (le plus|obtenu)|nivel de (estudios|educacion|escolaridade)|escolaridade|opleidingsniveau|hoogst genoten|titolo di studio"
)
CERTIFICATE = re.compile(
    r"\b(certif(ied|ication|icate)s?|chartered|registered|licen[cs]ed?|accredit(ed|ation)|qualified|registration|membership)\b(?!.{0,20}\b(experience|to drive))"
)
YEARS = re.compile(
    r"\bhow many years\b|\bhow long (have|had) you\b|\bhow much (\w+ )?experience\b|\bnumber of years\b|\byears?'? (of )?((\w|[+#./&-])+ ){0,6}experience|\bexperience\b.{0,40}\byears?\b|\byears (working|using|in|with|as)\b|\d+\s*\+?\s*(or more )?(years?|yrs?)\b"
    r"|berufsjahre|jahre.{0,20}(berufs)?erfahrung|annees d'experience|anos de experiencia|jaren? (werk)?ervaring|anni di esperienza"
)
SKILL = re.compile(
    r"^\W*(do you (know|use) |(do you have|have you (got |had )?|have you ever|are you|did you|have you)\b.{0,60}\b(experience|knowledge|familiar(ity)?|proficien(t|cy)|experienced|skilled|used?|worked|know|expertise|understanding|background|comfortable)\b)"
)
LETTER = re.compile(
    r"cover(ing)? letter|motivationsschreiben|anschreiben|lettre de motivation|carta de (presentacion|motivacion|apresentacao)|motivatiebrief|lettera (di presentazione|motivazionale)|letter of (motivation|interest)"
)
FILE_LETTER = re.compile(
    r"\bcover|motivation|anschreiben|\bletter|lettre|carta de|presentacion|apresentacao|motivatie|lettera"
)
FILE_CV = re.compile(r"resume|\bcv\b|curriculum|lebenslauf|curriculo|hoja de vida")

# Words that make an unrecognised question the person's own all the same
ONLY_YOU = re.compile(
    r"\bearn(ed|ing|ings)?\b(?! (trust|respect))|[$£€]\s?\d|\b\d+k\b|\bjoin us\b|\bmoving to\b|arrest|\bdriving (record|offen)|\bcontract that\b|\blaptop\b|internet connection|\bhow long have you\b|\blanguages (spoken|do you)|other languages|\bvisa\b|immigra|legally|authori[sz]ed to|right to work|citizen|\bclearance\b|criminal|convict|felony|background check|non-?compete|work permit|\bsalary|compensation|\bcertif|licen[cs]e|\bdegree\b|\bgpa\b|relocat"
    r"|disabilit|medical|health condition|\bpregnan|\breligio|ethnic|\bbankrupt|\bavailab|\bin[- ]?person\b|\boffices?\b|days (a|per) |acknowledge and agree|practical training|h-?1b|\bgraduat|\bgrades?\b|\bscores?\b|high school|secondary school|\benrolled|do you (currently )?(hold|possess)|government (official|entity)|business entity|\brejected|\bformer\b|alumn|equal (employment )?opportunit|degrees|qualifications|\blanguage \d|pronounce|pronunciation|twitter|instagram|facebook|tiktok|tax resident|\bcontractor\b|\blawsuit|social security|\bssn\b|national insurance|passport|bank account|tax (id|number)|\bnin\b|\bbvn\b|export control|sanction"
)

# Asked the other way round: "no restrictions", "fewer than two years", "never worked with"
TWIST = re.compile(
    r"\b(restrict\w*|limits?|limitations?|limited|conditions? (on|attached)|fewer|less than|under \d|no more than|up to \d+ years?|never|lack\w*|denied|refused|revoked|withdrawn|lost|suspended|no longer|unless|without|expired)\b"
)
# What a model may write about from the CV. It may write about nothing else.
OPEN = re.compile(
    r"\bwhy\b|\bdescribe|tell us|\bexplain|\bhow (do|did|does|would|have|has|will|might|can) (?!you (hear|find|start|join))|\bwhat (do you (understand|think|know|enjoy|like|bring|consider|hope|look for)|does|interests?|motivates?|excites?|excited|makes|attract\w*|appeals?|are you (most )?(proud|passionate|looking|interested)|would you|has been|was the|were the|is the (most|best|hardest|biggest)|kind of|experience|skills?|tools?|technolog\w*|programming|draws|influenced)"
    r"|\bwhich (of the following|programming|tools?|technolog\w*|skills?|frameworks?)|give (us )?an example|\bexample of|\bfavou?rite|\b(biggest|greatest|proudest)\b|summar|cover letter|personal statement|about (you|yourself)\b|\bexperiences?\b|\bskills?\b|\bexpertise\b|\bprojects?\b|achievement|accomplish|proud|responsibilit|strength|motivation|anything else|additional (information|comments)|\bcomments\b|message to|\bmanaged? (a |people|teams?)|interest in"
    r"|warum|beschreib|pourquoi|decrivez|por que\b|describ|descrev|waarom|beschrijf|perche|descriv|motiva"
)
HISTORY = (
    ("history_company", r"\b(company|employer|organi[sz]ation|business)\b|entreprise|unternehmen|firma|empresa|bedrijf|azienda|arbeitgeber|werkgever"),
    ("history_title", r"\b(title|position|role|job)\b|intitule|poste|stelle|puesto|cargo|functie|ruolo|posizione"),
    ("history_start", r"\b(start|from|began|begin)|debut|beginn|\bvon\b|inicio|inizio|\bvan\b"),
    ("history_end", r"\b(end|to|until|left|finish)\b|\bfin\b|\bende\b|\bbis\b|\bfim\b|\bfine\b|einde|\btot\b"),
    ("history_location", r"\blocation|\bcity|\bcountry|\bort\b|\bville|\bciudad"),
    ("history_summary", r"descri|responsib|duties|summary|achievement|aufgaben|tareas"),
)  # fmt: skip
SCHOOLING = (
    ("education_start", r"\b(start|from|began)\b"),
    ("graduation", r"\b(end|to|graduat\w*|completed?|completion|year)\b"),
    ("education_school", r"\b(school|university|college|institution|institute)\b|universit|ecole|hochschule|escuela|escola|scuola"),
    ("field_of_study", r"\b(field|major|discipline|subject|course|area) ?(of study|studied)?\b|studiengang|domaine"),
    ("education_level", r"\b(degree|qualification|level|award)\b|abschluss|diplome|titulo"),
    ("grade", r"\b(gpa|grade|result|classification|score)\b"),
)  # fmt: skip
