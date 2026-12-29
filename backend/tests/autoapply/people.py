"""Three invented people, for the tests of what a question means and who may answer it."""

from datetime import UTC, datetime

from app.autoapply.planner import Person

NOW = datetime(2026, 3, 2, 9, 0, tzinfo=UTC)


def _said(**values: str) -> dict[str, dict[str, str]]:
    return {k: {"value": v, "source": "saved answer"} for k, v in values.items()}


# A Nigerian living in Lagos, applying abroad
ADA = Person(
    known=_said(
        work_countries="Nigeria",
        citizenship="Nigerian",
        requires_sponsorship="Yes",
        notice_period="1 month",
        salary_expectation="60,000 USD per year",
        relocate="Yes",
        years_experience="8",
        email="ada.obi@example.com",
    ),
    cv={
        "contact": {
            "name": "Ada Obi",
            "email": "ada.obi@example.com",
            "phone": "+234 803 555 0142",
            "location": "Lagos, Nigeria",
        },
        "links": ["https://www.linkedin.com/in/ada-obi-demo", "https://github.com/adaobi-demo"],
        "history": [
            {
                "title": "Senior Backend Engineer",
                "company": "Paystream",
                "start": "Jan 2021",
                "end": "Present",
                "summary": "Runs payment services in Python on Kubernetes and AWS.",
            },
            {
                "title": "Software Engineer",
                "company": "Kudi Labs",
                "start": "Jan 2018",
                "end": "Dec 2020",
                "summary": "Built web services in Python and PostgreSQL.",
            },
        ],
        "education": ["BSc Computer Science, University of Lagos, 2017"],
        "skills": ["Python", "Kubernetes", "PostgreSQL", "AWS", "Docker", "SQL"],
    },
    cv_text="Ada Obi. Senior Backend Engineer. English (native), Yoruba (native), French (B1).",
    now=NOW,
)

# A US citizen
SAM = Person(
    known=_said(
        work_countries="United States",
        citizenship="US citizen",
        requires_sponsorship="No",
        notice_period="2 weeks",
        salary_expectation="150,000 USD per year",
        relocate="No",
        years_experience="4",
        eeo_gender="Male",
        date_of_birth="1995-06-14",
    ),
    cv={
        "contact": {
            "name": "Sam Rivers",
            "email": "sam.rivers@example.com",
            "phone": "+1 512 555 0188",
            "location": "Austin, TX, United States",
        },
        "links": ["https://www.linkedin.com/in/sam-rivers-demo"],
        "history": [
            {
                "title": "Product Manager",
                "company": "Bluebonnet Health",
                "start": "Feb 2022",
                "end": "Present",
                "summary": "Leads the roadmap for a scheduling product used by clinics.",
            }
        ],
        "education": [
            "MBA, University of Texas at Austin, 2021",
            "BA Economics, Rice University, 2017",
        ],
        "skills": ["Roadmaps", "SQL", "User research", "Certified Scrum Product Owner"],
    },
    cv_text="Sam Rivers. Product Manager. English (native), Spanish (conversational).",
    now=NOW,
)

# A Pole living in Berlin, who needs a sponsor in the UK
EVA = Person(
    known=_said(
        work_countries="European Union",
        citizenship="Polish",
        notice_period="3 months",
        salary_expectation="65,000 EUR per year",
        relocate="Yes",
        years_experience="6",
        driving_licence="Yes",
    ),
    cv={
        "contact": {
            "name": "Ewa Nowak",
            "email": "ewa.nowak@example.com",
            "phone": "+49 151 5550 1234",
            "location": "Berlin, Germany",
        },
        "links": ["https://www.linkedin.com/in/ewa-nowak-demo", "https://ewanowak.example.com"],
        "history": [
            {
                "title": "Accountant",
                "company": "Spree Handel GmbH",
                "start": "Mar 2020",
                "end": "Present",
                "summary": "Month-end close and VAT returns in SAP.",
            }
        ],
        "education": ["Master of Science in Finance, Warsaw School of Economics, 2019"],
        "skills": ["SAP", "Excel", "DATEV", "ACCA"],
    },
    cv_text="Ewa Nowak. Accountant. Polish (native), German (C1), English (C1).",
    now=NOW,
)

PEOPLE = {"ada": ADA, "sam": SAM, "eva": EVA}
