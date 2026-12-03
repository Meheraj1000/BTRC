# FYDP (Phase-I) Evaluation Report

**Daffodil International University**  
**Department of Computer Science and Engineering**  
**Reporting period: Fall 2026**

## Project identification

**I. Project title**  
Nirapad Transit: An AI-Enabled National Smart Public Transport Management and Safety System Using GPS and Real-Time Monitoring for Bangladesh

**II. Group members**

1. Name: ______________________________ &nbsp;&nbsp; Student ID: ________________
2. Name: ______________________________ &nbsp;&nbsp; Student ID: ________________

**III. Supervisor**

Name: ______________________________  
Designation: ______________________________

**IV. Co-supervisor**

Name: ______________________________  
Designation: ______________________________

**V. Submission date:** ______________________________

**VI. Certificate**

“This is to certify that the final year design project work until Phase-I evaluation held on ___________________, titled as stated in Sec. I, executed by the students’ group mentioned in Sec. II, have been found satisfactory and every section of this report is reflecting the same.”

Signature of supervisor and date: ______________________________

## Project insights

### Thematic areas

☒ Artificial Intelligence and Machine Learning

☐ Deep Learning

☐ Health Informatics

☒ Cybersecurity

☒ Software Engineering and Development

☐ Blockchain Technology

☒ Internet of Things (IoT)

☒ Computer Networks

☐ Computer Vision

☐ Natural Language Processing (NLP)

☐ Robotics

☐ Game Development

☒ Cloud Computing

☐ Image Processing  

Others: intelligent transport systems for public-service monitoring in Bangladesh.

Artificial intelligence is present as rule-based arrival and driving checks, plus a separate experimental comparison of tabular models on synthetic data. Cybersecurity is present as authentication, authorization, rate limiting, and audit logging. Internet of Things is present as a GPS ingest contract. Phase I feeds that contract from a simulator. Cloud computing is present because the web application has been published for demonstration, while the API and database still run on the development computer.

### Software packages, tools, and programming languages

| Layer | Tools and languages |
| --- | --- |
| Languages | TypeScript, JavaScript, SQL, Python, and Dart for the Flutter client source |
| Web client | Next.js 14, React 18, Tailwind CSS, Leaflet, OpenStreetMap tiles, html5-qrcode |
| API | Node.js 20 or newer, Express 4, Prisma 6, Socket.IO 4, Zod, Helmet, bcryptjs, JSON Web Token (HS256), express-rate-limit, Winston |
| Database | PostgreSQL 16. Redis 7 is declared in Docker Compose and is not called by the application code. |
| Reports | csv-stringify, ExcelJS, and PDFKit |
| Mobile | Flutter source for passenger and driver screens. A phone build is planned for the next phase. |
| Machine learning | pandas, NumPy, scikit-learn, XGBoost, Matplotlib, Joblib, and Jupyter. Training is local and optional. |
| Verification and delivery | Vitest, Supertest, Docker Compose, Git, and Vercel for the web demonstration |
| Map and time | OpenStreetMap through Leaflet. Road geometry may be requested from the public OSRM driving service. The interface uses Asia/Dhaka. The database stores UTC. |

## Course outcomes addressed in Phase I

| CO | Description | PO |
| --- | --- | --- |
| CO4 | Perform economic evaluation, cost estimation, and apply suitable project management procedures throughout the FYDP lifecycle while developing Nirapad Transit. | PO11 |
| CO6 | Select and apply appropriate methodologies, resources, and contemporary engineering and IT tools for design, modelling, and implementation of Nirapad Transit. | PO5 |
| CO7 | Assess societal, health, safety, legal, and cultural responsibilities related to a public-transport monitoring system for Bangladesh. | PO6 |
| CO10 | Operate effectively as an individual and as a member or leader of the project group during requirements, implementation, testing, and reporting. | PO9 |

## 1. Project overview

### 1.1 Introduction

Public-transport oversight needs one fleet record and several different views of it. A passenger needs the next bus and a way to report a problem. A driver needs the assigned vehicle, route, and trip. An owner needs that company’s fleet only. BRTA needs fitness, licence, and violation context. Police and government monitors need location, speed, route departure, and emergency reports. Giving every user the same screen would expose private operational data. Building a separate product for each office would make the records diverge.

Nirapad Transit is a Phase-I prototype of one web platform for those roles. Sign-in is checked on the server. The demonstration fleet moves on a map of Bangladesh under simulator control. The same update can raise an overspeed or route-departure alert. A passenger or driver can create an in-application SOS or complaint, and an authorised desk can see it. The screen states that positions are simulated and that a real emergency is reported by calling 999.

The objective of this phase is a complete academic prototype: data model, access control, tracking, safety workflow, monitoring desks, bilingual interface, tests, and a written limit on what the prototype is. It is not a replacement for BRTA, a police control room, or a commercial vehicle-tracking service.

### 1.2 Background study

Road injury remains a national safety problem. The World Health Organization’s 2023 country profile for Bangladesh records 5,084 officially reported road-traffic fatalities in 2021 and a WHO estimate of 31,578 deaths for the same year, with a wide confidence interval. The profile also records periodic vehicle inspection and a national road-safety strategy, and it counts 76,903 registered buses [1]. A bus is therefore both a public service and a safety-critical vehicle. Passengers and regulators still lack a shared, role-appropriate view of where a bus is, who is driving it, and whether it remains on the permitted route.

The Road Transport Act, 2018, and the Road Transport Rules, 2022, already give the regulator a basis for registration, fitness, and technical conditions. In 2026 the Road Transport and Highways Division and BRTA required an operating GPS device on public-transport vehicles, and they linked proof of that device to registration and fitness renewal. Published accounts of the notice describe central visibility of location, route, and speed, including overspeed and route departure, for regulators and law enforcement [2], [3]. A feasibility study for a national GPS-based intelligent transport system has also been commissioned for BRTA [4]. The policy direction is clear. A student project cannot attach itself to that national server.

The engineering pieces required by such a platform are well established and were selected for that reason. A JSON Web Token carries a signed identity between the browser and the API, while authorization remains a server-side decision [5]. OpenStreetMap provides a map background without a commercial tile licence [6]. Tabular learners such as those in scikit-learn, and gradient boosting as implemented by XGBoost, are standard tools when a labelled history exists [7], [8]. This repository does not contain a licensed national GPS history, so those learners stay in an experimental folder.

### 1.3 Gap analysis

The background study leaves five gaps. Phase I closes the first four in software and records the fifth as future work.

1. **Collection is not the same as access.** A tracker can emit points. Passengers, owners, drivers, BRTA, police, and government staff still need different pages, and they must not read one another’s private records.
2. **Several safety checks do not require a trained model.** Speed against a route limit, and distance from an assigned road, can be decided with explicit thresholds. A learned accident or congestion model needs history that this project does not have.
3. **There is no lawful practice environment.** The group cannot send class-project traffic into the live BRTA register or a police dispatch line. A labelled simulator and demo accounts are the responsible substitute.
4. **Operational language excludes ordinary users.** Codes such as `STALE` and `ON_ROUTE` are meaningful to a developer and opaque to a passenger or an officer, especially when the interface must also work in Bangla.
5. **Hardware and institutional connection remain open.** No GPS modem is attached, no BRTA database is queried, and the on-screen SOS does not place a 999 call.

## 2. Objectives

Phase I has the following objectives. Each one has a corresponding implementation in the repository.

1. Define a seven-role transport platform and enforce every privileged action on the server, not only in the browser.
2. Persist users, companies, buses, drivers, routes, stops, trips, GPS history, latest GPS, alerts, SOS requests, complaints, lost-and-found items, notifications, and audit records in PostgreSQL.
3. Accept a documented GPS update, retain the newest point separately from history, and draw the bus on a map of Bangladesh.
4. Detect overspeed and route departure with stated numeric rules, and show the resulting alert only to roles allowed to see it.
5. Provide passenger, driver, owner, police, BRTA, government, and administrator workflows for daily monitoring, SOS, complaints, notifications, and reports.
6. Present the interface in English and Bangla, with a short explanation of what each signed-in page is for.
7. Keep the experimental ETA comparison on synthetic rows separate from the rule-based arrival estimate used by the API.
8. State, in the software and in this report, which behaviour is operational, which is simulated, and which is not yet connected.

## 3. Methodology and requirement specification

### 3.1 Research design and prototype design

The method is design-and-build. It is not a field trial and not a survey of passengers. Requirements were taken from the job of each role and implemented as successive modules: architecture and database, authentication, fleet records, GPS, route compliance, dashboards, police monitoring, passenger flows, SOS, complaints, the owner portal, notifications, and the experimental model. Each module is recorded in the repository so that a later change can be traced to the behaviour it was meant to protect.

The running system has four parts.

| Part | Responsibility |
| --- | --- |
| Next.js web application | Pages for all seven roles, the map, Bangla and English text, and QR scan |
| Express API | Identity, role checks, fleet rules, GPS ingest, alerts, SOS, complaints, reports |
| PostgreSQL through Prisma | Durable records and a bounding-box query for nearby buses |
| GPS simulator and Python folder | Demo movement along city corridors, and an optional synthetic ETA experiment |

On the published demonstration site, the phone talks only to the website. The website forwards the request to the API address published for that session. The API itself remains on the development computer. That split lets the group demonstrate one public address without placing the database on an unattended server.

```
Passenger, driver, owner, BRTA, police, government, administrator
        |
        v
Next.js web application
        |
        v
Express API with JWT and role checks
        |
        +-- PostgreSQL
        +-- Socket.IO location events
        +-- Speed and route rules
        ^
        |
GPS simulator (demonstration)
        |
Python ETA experiment (synthetic, not loaded by the API)
```

A password is hashed with bcrypt at cost 12 and is never returned. Sign-in issues an HS256 access token, with a default life of eight hours, and a refresh token, with a default life of seven days. The refresh token is stored only as a SHA-256 hash and is rotated on use. Logout revokes the refresh rows. Public registration creates a passenger account only. Password reset and email verification are not part of this phase.

A passenger receives a short location record: bus identity, registration, coordinates, speed, heading, time, route name, and a status colour. Police, government, BRTA, and administrator sessions receive the operational record, which adds device, driver, trip, and company context. Owners receive only their own fleet. A point older than 45 seconds is marked stale. Nearby search uses a PostgreSQL bounding box and then a haversine refinement, so the database does not compute a full distance for every historical row.

### 3.2 Data collection and need assessment

No passenger survey and no BRTA extract were collected. The need was established from the safety and GPS context in Section 1.2 and from the task each role must finish.

| Role | Task the prototype supports |
| --- | --- |
| Passenger | Find a route or bus, scan the code on a bus, file a complaint or a lost-and-found report, and send an in-app SOS |
| Driver | See the assigned bus and route, start and end a trip, share a simulated location, and send an SOS |
| Owner | See only that company’s buses, drivers, routes, trips, and complaints |
| Police | Look up a registration number, watch emergencies, and open alerts for the assigned area |
| BRTA | Review vehicle, driver, licence, fitness, and violation records held in the demo database |
| Government | See a country-wide monitoring view without editing an owner’s records |
| Administrator | Manage users and records, and read the audit log |

Demonstration positions are produced by the GPS simulator. It moves seeded buses along corridors in Dhaka, Chattogram, Sylhet, Rajshahi, and Khulna, and it can be told to speed, leave the route, or raise an emergency. Each stored point can be labelled as simulation. The learning folder can generate 4,000 synthetic rows for an arrival-time experiment. Those rows are not trips observed in Bangladesh.

### 3.3 Analysis techniques

| Question | Method | Treatment in this phase |
| --- | --- | --- |
| May this user open this record? | Role matrix, ownership check, and Zod validation of the request body | Operational |
| Is the bus speeding? | Compare reported speed with the route limit plus a configured margin | Operational |
| Has the bus left the route? | Measure distance from the point to the assigned road line. The line may be the stored corridor or a road geometry from OSRM. A near band is 100 metres. A departure band is 250 metres. Three consecutive off-route samples are required before the state becomes off-route, and two on-route samples are required before it returns. An alert is raised on the transition and is cooled down for two minutes. | Operational for the demonstration thresholds |
| When might the bus arrive? | Heuristic from remaining distance, recent speed, and hour of day | Prototype endpoint. It does not load a trained model. |
| Which tabular model fits synthetic arrival rows? | Linear regression, random forest, gradient boosting, and XGBoost, scored with MAE, RMSE, and R² after a local training run | Experimental. No score is copied into this report. |
| Does a module still behave as specified? | Vitest and Supertest across 23 backend test files, including authentication, GPS, routes, SOS, police flows, passengers, dashboards, and security | Evidence for the development environment, not a national load test |

## 4. Progress achieved

### 4.1 Completed tasks

1. **Architecture and database.** The API, web application, simulator, and experimental model are separate folders. The schema covers users, roles, permissions, police areas, companies, buses, GPS devices, routes, stops, assignments, trips, GPS history, the latest GPS point, compliance state and events, alerts, SOS, complaints, lost and found, notifications, street-camera records, and audit logs.
2. **Authentication and access control.** Sign-in, refresh, and logout behave as described in Section 3.1. Seven roles are enforced on the server. Demo accounts are seeded, and the sign-in page presents them as practice accounts rather than government credentials.
3. **Fleet records.** Administrators and owners can maintain companies, buses, drivers, routes, and GPS-device records within their permission. A bus can carry a QR token so a passenger can open that vehicle.
4. **Live map and compliance.** The simulator posts locations. The API stores history and a latest-point row. The map uses green, yellow, and red cues. Overspeed and route-departure rules create alerts for authorised desks.
5. **Safety workflows.** Passengers and drivers can create an SOS. Police and government desks can review and update that workflow. Complaints and lost-and-found reports keep ownership limits. Notifications are stored and, on the development server, can be emitted through Socket.IO. The published website uses HTTP polling because that host does not keep a permanent socket process.
6. **Monitoring desks and reports.** Administrator, government, BRTA, police, and owner dashboards read the demo database. Authorised users can download CSV, Excel, and PDF reports. Street-camera records are included as a demonstration desk, not as a live police video network.
7. **Passenger and driver pages.** A passenger can search routes, open a bus, scan a code, and see the boarded-bus page. A driver can open the assigned bus, route, and trip.
8. **Language and explanation.** The interface switches between English and Bangla. Each signed-in page states what the user can do there. Status values are written in words, for example “Location is out of date.” A banner tells the user to call 999 for a real emergency.
9. **Verification and demonstration hosting.** Backend tests cover the modules above. The web application has been built and published. The public site forwards API calls to a temporary link on the development computer. That link is a demonstration aid.
10. **Experimental arrival-time folder.** Scripts can generate synthetic rows and compare scikit-learn and XGBoost models. The API does not load the saved models.

### 4.2 Results obtained

The following behaviour has been observed on the development stack. Sign-in has also been observed through the published website while the development API and its public link were running.

| Check | Result |
| --- | --- |
| API health | The local API returns success while PostgreSQL is running. |
| Sign-in | A seeded account receives an access token from the published website when the API link is up. |
| Role separation | Each role opens its own home. The server rejects a role that does not own the record. |
| Map | Simulated buses appear on the OpenStreetMap view and move while the simulator runs. |
| Alerts | Simulator commands for overspeed and route departure produce alerts on authorised desks. |
| SOS and complaints | A passenger SOS is visible on the police and government desks. An authorised user can review a complaint. |
| Reports | CSV, Excel, and PDF downloads are available on authorised report pages. |
| Language | Bangla mode translates navigation, the page explanation, and the common status words. |
| Model scores | Not reported. A score will be taken only from `ml/results/eta_metrics.json` after training on the machine used for the defence. |

## 5. Challenges faced

| No. | Issue and challenge | Strategy or plan |
| --- | --- | --- |
| 1 | A class prototype can be mistaken for a live BRTA or police system. | Demo names, an on-screen simulation banner, and an explicit written scope. Real emergencies are directed to 999. |
| 2 | No licensed national GPS history is available for training. | Use explicit speed and distance rules in the API. Keep the learner on a synthetic generator, and do not publish a score that the group cannot regenerate. |
| 3 | The published website cannot hold a permanent Socket.IO process, and the temporary API link stops when the development computer, Docker, or the link process stops. | Use HTTP polling on the public site. Keep Socket.IO for the long-running development API. Restart Docker, the API, and the link before a demonstration, and replace the temporary link in the next phase. |
| 4 | Passengers and officers need different location detail, and raw status codes are hard to read in both English and Bangla. | Serve a public location record and a fuller operational record. Explain each page in one sentence and show status in ordinary words. |

## 6. Next steps

| No. | Next task | Estimate of completion (MM-YY) |
| --- | --- | --- |
| 1 | Run the arrival-time trainer, save the metrics file, and report only those figures. Decide whether the API should call the model. | 12-26 |
| 2 | Replace the temporary public link with one stable demonstration host so sign-in does not depend on a laptop tunnel. | 01-27 |
| 3 | Connect one physical GPS device in device mode and compare its points with the simulator, including gaps and delay. | 02-27 |
| 4 | Build the Flutter passenger and driver applications on a phone against that stable host, and rehearse one evaluation path for each role. | 03-27 |

These months assume that Phase I is followed by work through Spring 2027. They will be revised if the department fixes different dates.

## 7. Updated timeline

Week numbers follow the Phase-I template. **A** is the actual work period already represented in the repository. **E** is the estimated work period for the tasks in Section 6.

| Task | 6 | 7 | 8 | 9 | 10 | 11 | 12 | 13 | 14 | 15 | 16 | 17 | 18 | 19 | 20 | 21 | 22 | 23 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1. Study, objectives, and architecture | A | A |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |
| 2. Database, sign-in, and roles |  | A | A | A |  |  |  |  |  |  |  |  |  |  |  |  |  |  |
| 3. Fleet, driver, route, and company records |  |  |  | A | A | A |  |  |  |  |  |  |  |  |  |  |  |  |
| 4. GPS simulator, map, and route rules |  |  |  |  |  | A | A | A |  |  |  |  |  |  |  |  |  |  |
| 5. SOS, complaints, police, and government desks |  |  |  |  |  |  |  | A | A | A |  |  |  |  |  |  |  |  |
| 6. Passenger and driver pages, reports, and Bangla text |  |  |  |  |  |  |  |  |  | A | A |  |  |  |  |  |  |  |
| 7. Experimental ETA scripts and this report |  |  |  |  |  |  |  |  |  |  | A | A |  |  |  |  |  |  |
| 8. Stable host, device GPS, and phone applications |  |  |  |  |  |  |  |  |  |  |  |  | E | E | E | E | E | E |

Actual work period: weeks 6 to 17, for tasks 1 to 7. Estimated work period: weeks 18 to 23, for task 8. Empty cells are not claimed.

## 8. Resources utilized

| Resource | Use in this phase |
| --- | --- |
| Student computers | API, web application, simulator, tests, and this report |
| Docker Desktop | PostgreSQL 16 for the demonstration database |
| Node.js and the open-source libraries in the tools table | Implementation and automated tests |
| Python environment | Optional synthetic arrival-time experiment |
| OpenStreetMap and the public OSRM service | Map background and road geometry |
| Git and GitHub | Source history |
| Vercel | Hosting of the web demonstration |
| Temporary tunnel on the development computer | Path from the published website to the API |
| Department template and supervisor consultation | Structure and certification of this report |

No paid dataset, map licence, or GPS handset was required for the Phase-I demonstration.

## 9. Project management and financial analysis

### 9.1 Management procedure

The work was managed as a sequence of modules rather than as an open-ended coding exercise. A module was accepted when its server checks, role limits, and demonstration path were in place, and when the repository note distinguished implemented behaviour from simulated or future behaviour. Source changes are kept in Git. Database passwords and token-signing secrets remain in environment files and are not printed in this report.

The work breakdown used for the phase is below. The group will write the member’s name against each package on the signed copy.

| Work package | Responsibility | Evidence |
| --- | --- | --- |
| Requirements, this report, and the evaluation script | Group lead | This report and the project README |
| API, database, and access control | Backend member | `backend/` and its test files |
| Role pages, map, and Bangla interface | Frontend member | `frontend/` |
| Simulator, database startup, and demonstration link | Operations member | `gps-simulator/` and Docker Compose |

Before an evaluation sitting, the group starts Docker, confirms the API health response, and only then opens the published website. That order avoids a failed sign-in caused by a stopped database or a closed tunnel.

### 9.2 Cost estimation

Two different costs are reported. The first is money spent. The second is the value of student time, which was not paid as a salary but is part of an economic evaluation.

**Cash expenditure in Phase I**

| Item | Treatment | Cash cost (BDT) |
| --- | --- | --- |
| Licences for Node.js, PostgreSQL, Next.js, Prisma, Leaflet, Python, and scikit-learn | Open-source software | 0 |
| Map tiles and road geometry | Public OpenStreetMap and OSRM services | 0 |
| Web demonstration host | Free demonstration tier | 0 |
| Database host | PostgreSQL on a student computer | 0 |
| GPS handset and SIM | Not purchased | 0 |
| Laptops, electricity, and home internet | Already available for study | Not charged to the project |
| **Phase-I cash outlay** | | **0** |

**Imputed development effort**

The estimate below is a planning figure for the modules already built. It is not a timesheet certified by an employer. The valuation uses BDT 250 per hour, a conservative rate for junior software work in Bangladesh, and is stated as an assumption.

| Package | Estimated hours |
| --- | --- |
| Study, objectives, and architecture | 40 |
| Database, sign-in, and roles | 80 |
| Fleet, driver, route, and company records | 70 |
| GPS simulator, map, and route rules | 90 |
| SOS, complaints, police, and government desks | 80 |
| Passenger and driver pages, reports, and Bangla text | 60 |
| Tests, demonstration hosting, and this report | 40 |
| **Total** | **460** |

Imputed effort value = 460 hours × BDT 250/hour = **BDT 115,000**. No member was paid this amount. It measures the academic effort invested in the prototype.

**What Phase I deliberately did not buy**

A national deployment would add a tracker and a data plan on each bus, a staffed server, support, and a written connection to BRTA. Those prices must come from a current vendor quotation and from an authorised project proposal. They are excluded here because the university demonstration cannot lawfully attach this prototype to the national register. The economic decision in Phase I was to spend effort on a complete role-based prototype, at zero licence cost, rather than to purchase hardware that could not be connected.

## 10. Future considerations

1. **Legal boundary.** Reading or writing the live BRTA register, or delivering an SOS into a police dispatch system, requires written permission. Until that permission exists, the prototype remains a simulation.
2. **Safety boundary.** The on-screen SOS does not contact an ambulance or a police unit. The evaluation script and the product banner both direct a real emergency to 999.
3. **Privacy.** A location history can reveal a driver’s day. The fuller record stays with authorised roles, owners see only their fleet, and sensitive changes are written to the audit log.
4. **Availability.** The public demonstration fails when the student computer sleeps or Docker stops. The next phase removes that dependency.
5. **Model risk.** An arrival-time accuracy figure will be published only together with the metrics file from a run the group can repeat.
6. **Language and access.** Bangla coverage on the passenger and police pages will be checked again on a phone-sized screen before the final defence.
7. **Sensor quality.** Simulator points are smooth. A physical device will include gaps, indoor error, and delay. Device mode has to accept those faults before the feed is described as live.

## 11. Conclusion

Phase I delivered a working, role-based public-transport platform for academic demonstration in Bangladesh. Administrators, government users, BRTA, police, owners, drivers, and passengers each have a path through one database, and the server checks who may use that path. Demo buses can be followed on a map, tested against explicit speed and route rules, and used to practise SOS, complaint, notification, and report flows. English and Bangla text, a one-sentence explanation on each page, and an emergency banner make the demonstration understandable to a non-technical user.

The intelligence in the running system is rule-based: speed against a limit, and distance from an assigned road, with consecutive samples to absorb noise. The Python folder is a separate experiment on synthetic data and is not offered as a national predictor. The published website can sign a user in only while the development API is running and reachable. Those boundaries are part of the engineering result. The next phase is a stable host, a repeatable arrival-time measurement, one physical GPS trial, and a phone build, still without presenting the prototype as a government system.

## References

[1] World Health Organization, “Bangladesh,” in *Global Status Report on Road Safety 2023: Country and Territory Profiles*. Geneva, Switzerland: WHO, 2023. [Online]. Available: https://cdn.who.int/media/docs/default-source/country-profiles/road-safety/road-safety-2023-bgd.pdf

[2] “GPS tracking mandatory for public transport from August 1,” *The Daily Star*, Jul. 27, 2026. [Online]. Available: https://www.thedailystar.net/news/news/gps-tracking-mandatory-public-transport-august-1-4234056

[3] “BRTA permits 26 companies to sell GPS devices for motor vehicle,” *Bonik Barta*, Aug. 16, 2026. [Online]. Available: https://en.bonikbarta.com/bangladesh/brQvjM00bCIKBfPX

[4] Geo-Planning for Advanced Development Ltd., “Feasibility study for deployment of Global Positioning System (GPS) in public transport (DGPS),” project note prepared for the Bangladesh Road Transport Authority. [Online]. Available: https://www.gpad.com.bd/projects/193

[5] M. Jones, J. Bradley, and N. Sakimura, “JSON Web Token (JWT),” RFC 7519, May 2015. [Online]. Available: https://www.rfc-editor.org/rfc/rfc7519

[6] OpenStreetMap contributors, “OpenStreetMap.” [Online]. Available: https://www.openstreetmap.org

[7] F. Pedregosa *et al.*, “Scikit-learn: Machine learning in Python,” *Journal of Machine Learning Research*, vol. 12, pp. 2825–2830, 2011.

[8] T. Chen and C. Guestrin, “XGBoost: A scalable tree boosting system,” in *Proc. 22nd ACM SIGKDD Int. Conf. Knowledge Discovery and Data Mining*, San Francisco, CA, USA, 2016, pp. 785–794.

[9] People’s Republic of Bangladesh, *Road Transport Act, 2018*. The GPS requirement reported in [2] is also described as relying on the Road Transport Rules, 2022.

## Appendix

### A. Scope labels used in the defence

| Label | Meaning in this project |
| --- | --- |
| Operational | Implemented and checked on the server for the demonstration data |
| Simulation | Movement produced by the GPS simulator, not by a modem on a bus |
| Prototype | A working rule, such as the arrival-time endpoint, that is not a trained model |
| Experimental | The Python comparison, which runs only when the group trains it locally |
| Not connected | Live BRTA data, police dispatch, and a 999 voice call |

### B. Suggested evaluation sequence

1. Read the banner that the system is a practice environment and that 999 is the real emergency number.
2. Sign in as the passenger, open or scan a demo bus, and create a complaint.
3. Sign in as the police user and show the vehicle lookup or the same SOS.
4. Start the simulator, show a bus move, and then show an overspeed or off-route alert.
5. Download one administrator report.
6. Switch one page to Bangla.
7. If asked about artificial intelligence, show the speed and route rules, and state that the Python models are an experiment on synthetic data.

### C. Direct answers to likely questions

| Question | Answer supported by the project |
| --- | --- |
| Is this connected to BRTA? | No. |
| Are the buses and their movements real? | No. The records are demo data and the movement is simulated. |
| Does SOS call the police or an ambulance? | No. It is an in-application workflow. A real emergency is a 999 call. |
| What is the model accuracy? | It is not claimed in this report. It will be read from the metrics file after a local training run. |
| Why has the live website sometimes rejected sign-in? | The API and the database run on the development computer, and the temporary public link was down. |
