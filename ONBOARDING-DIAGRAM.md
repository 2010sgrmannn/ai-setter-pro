# AI Setter Pro — System Flowcharts

Paste the code blocks below into https://mermaid.live to see the visual diagrams. They also render automatically on GitHub.

---

## 1. Full Message Flow (Webhook to Reply)

```mermaid
flowchart TD
    USER([User sends DM\non Instagram]) --> WEBHOOK[Instagram sends\nwebhook to server]

    WEBHOOK --> ECHO{Echo or\nnon-text?}
    ECHO -->|Yes| SKIP([Ignore])
    ECHO -->|No| CLIENT{Find client\nby IG account}

    CLIENT -->|Not found| SKIP2([Ignore])
    CLIENT -->|Found| TRIGGER{Trigger keywords\nconfigured?}

    TRIGGER -->|Yes| KWCHECK{Has keyword\nor existing convo?}
    KWCHECK -->|No| SKIP3([Ignore])
    KWCHECK -->|Yes| TIER1
    TRIGGER -->|No| TIER1

    TIER1[TIER 1\nInstant Filter\nZero cost]
    TIER1 -->|Story reply / emoji\nspam / reaction| SKIP4([Skip\nSave rate limit])
    TIER1 -->|Clear message| SCORE5[Default score 5\nSkip to routing]
    TIER1 -->|Ambiguous| TIER2

    TIER2[TIER 2\nHaiku Classifier\n$0.0001 per check]
    TIER2 --> SCORE[Lead Score 1-10]

    SCORE --> RATELIMIT{Check rate\nlimit status}
    SCORE5 --> RATELIMIT

    RATELIMIT --> TIER3[TIER 3\nSmart Routing]

    TIER3 -->|Score 1-3\nnew lead| IGNORE([Ignore])
    TIER3 -->|Score 1-3\nreturning| HAIKU_ACK[Haiku Ack\n2-5 word reply\n$0.0001]
    TIER3 -->|Score 4-6| NORMAL[Sonnet Normal\nDetect phase]
    TIER3 -->|Score 7-10| FAST[Sonnet Fast-track\nSkip to qualifying]

    HAIKU_ACK --> SEND_ACK[Send cheap reply\n1 message]

    NORMAL --> DEBOUNCE[Debounce 2s\nCombine rapid messages]
    FAST --> DEBOUNCE

    DEBOUNCE --> PHASE[Detect Phase\n+ Build Prompt]
    PHASE --> CLAUDE[Claude Sonnet\nPhase-based prompt]
    CLAUDE --> DELAY[Strategic Delay\n30s - 3min]

    DELAY --> VOICE{Voice-first\ndecision}
    VOICE -->|Opening| TEXT[Text only\n1-3 messages]
    VOICE -->|Qualifying single| TEXT
    VOICE -->|Qualifying multi| VN[Voice note\n1 message]
    VOICE -->|Pitching| VN
    VOICE -->|Closing| VN_PLUS[Voice note\n+ booking link]

    TEXT --> RATE[Record in\nrate limiter]
    VN --> RATE
    VN_PLUS --> RATE
    SEND_ACK --> RATE

    RATE --> SUPA[Log to Supabase\nPhase + score + outcome]
    SUPA --> DONE([Done])

    style SKIP fill:#ffebee,stroke:#f44336
    style SKIP2 fill:#ffebee,stroke:#f44336
    style SKIP3 fill:#ffebee,stroke:#f44336
    style SKIP4 fill:#ffebee,stroke:#f44336
    style IGNORE fill:#ffebee,stroke:#f44336
    style TIER1 fill:#fff3e0,stroke:#FF9800
    style TIER2 fill:#e3f2fd,stroke:#2196F3
    style TIER3 fill:#f3e5f5,stroke:#9C27B0
    style CLAUDE fill:#e3f2fd,stroke:#2196F3
    style VN fill:#e8f5e9,stroke:#4CAF50
    style VN_PLUS fill:#e8f5e9,stroke:#4CAF50
    style SUPA fill:#e0f2f1,stroke:#009688
```

---

## 2. 3-Tier Lead Filter

```mermaid
flowchart TD
    MSG([Incoming DM]) --> T1{TIER 1\nInstant Filter}

    T1 -->|Story reply| JUNK([SKIP])
    T1 -->|Pure emoji| JUNK
    T1 -->|Reaction word\nlol / haha / bruh| HISTORY1{Has\nhistory?}
    T1 -->|Spam pattern\nfollow me / crypto| JUNK
    T1 -->|Media only\nno text| JUNK
    T1 -->|Under 3 chars| JUNK

    HISTORY1 -->|Yes| PASS([PASS\nScore 5])
    HISTORY1 -->|No| JUNK

    T1 -->|Short ambiguous\n4-15 chars no history| T2{TIER 2\nHaiku Classify\n$0.0001}
    T1 -->|Clear message| PASS

    T2 --> SCORE[Score 1-10]

    SCORE --> T3{TIER 3\nRouting}

    T3 -->|1-3 new| IGNORE([IGNORE])
    T3 -->|1-3 returning| ACK([HAIKU ACK\n2-5 words])
    T3 -->|4-6| SONNET([SONNET\nNormal flow])
    T3 -->|7-10| FAST([SONNET\nFast-track])

    style JUNK fill:#ffebee,stroke:#f44336
    style IGNORE fill:#ffebee,stroke:#f44336
    style ACK fill:#fff3e0,stroke:#FF9800
    style SONNET fill:#e3f2fd,stroke:#2196F3
    style FAST fill:#e8f5e9,stroke:#4CAF50
```

---

## 3. Phase-Based Skill Loading

```mermaid
flowchart TD
    MSG([Message received]) --> DETECT[Detect Phase]

    DETECT --> SIGNALS{Intent\nsignals?}

    SIGNALS -->|"send it" / "I'm in"| CLOSING
    SIGNALS -->|Price question\nor buying signal| PITCHING
    SIGNALS -->|Offer question\nearly| QUALIFYING
    SIGNALS -->|None| COUNT{Message\ncount}

    COUNT -->|1-4| OPENING
    COUNT -->|5-10| QUALIFYING
    COUNT -->|11-16| PITCHING
    COUNT -->|17+| CLOSING

    subgraph OPENING["OPENING — ~800 tokens"]
        O1[Identity + personality]
        O2[Audience]
        O3[Opener rules]
        O4[Format rules]
    end

    subgraph QUALIFYING["QUALIFYING — ~1000 tokens"]
        Q1[Identity + personality]
        Q2[Audience]
        Q3[Qualification questions]
        Q4[Dig deeper rules]
        Q5[Format rules]
    end

    subgraph PITCHING["PITCHING — ~1200 tokens"]
        P1[Identity + personality]
        P2[Offers + details]
        P3[Social proof]
        P4[Validate + seed rules]
        P5[Format rules]
    end

    subgraph CLOSING["CLOSING — ~1300 tokens"]
        C1[Identity + personality]
        C2[Offers + details]
        C3[Objection handling]
        C4[Links]
        C5[Close rules]
        C6[Format rules]
    end

    style OPENING fill:#e3f2fd,stroke:#2196F3
    style QUALIFYING fill:#fff3e0,stroke:#FF9800
    style PITCHING fill:#fce4ec,stroke:#E91E63
    style CLOSING fill:#e8f5e9,stroke:#4CAF50
```

---

## 4. Conversation Flow (Setter Framework)

```mermaid
flowchart LR
    P1["OPENING\nmsg 1-4\n\nAcknowledge\nAsk ONE question\nGet them talking"] --> P2["QUALIFYING\nmsg 5-10\n\nDig deeper\nFind the real problem\nBuild rapport"]

    P2 --> P3["PITCHING\nmsg 11-16\n\nValidate them\nSeed the offer\nDrop social proof\n🎙️ VOICE"]

    P3 --> P4["CLOSING\nmsg 17+\n\nHandle objections\nConfirm timezone\nSend link\n🎙️ VOICE"]

    P2 -.->|Not qualified\nunder 18 / no budget| EXIT["Back off\ngracefully\nPlant seed"]

    P2 -.->|Buying signal\nprice question| P3
    P1 -.->|Hot lead\nscore 7-10| P2

    style P1 fill:#e3f2fd,stroke:#2196F3
    style P2 fill:#fff3e0,stroke:#FF9800
    style P3 fill:#fce4ec,stroke:#E91E63
    style P4 fill:#e8f5e9,stroke:#4CAF50
    style EXIT fill:#f5f5f5,stroke:#999
```

---

## 5. Voice-First Strategy

```mermaid
flowchart TD
    REPLY([AI generates reply]) --> PHASE{Current\nphase?}

    PHASE -->|Opening| TEXT([📝 Text only\n1-3 messages])
    PHASE -->|Qualifying| PARTS{How many\nparts?}
    PHASE -->|Pitching| VOICE([🎙️ Voice note\n1 message])
    PHASE -->|Closing| VOICE

    PARTS -->|1 part| TEXT
    PARTS -->|2-3 parts| VOICE

    TEXT --> COUNT[Rate limit:\n1-3 messages burned]
    VOICE --> COUNT1[Rate limit:\n1 message burned]

    style TEXT fill:#e3f2fd,stroke:#2196F3
    style VOICE fill:#e8f5e9,stroke:#4CAF50
```

---

## 6. Strategic Reply Delays

```mermaid
flowchart LR
    subgraph DELAYS["Reply Delays by Phase"]
        O["OPENING\n30-60s"]
        Q["QUALIFYING\n1-2 min"]
        P["PITCHING\n2-3 min"]
        C["CLOSING\n1-1.5 min"]
    end

    RATE{Rate limit\npressure?}

    O --> RATE
    Q --> RATE
    P --> RATE
    C --> RATE

    RATE -->|Green < 120| X1["1x delay"]
    RATE -->|Yellow 120-150| X15["1.5x delay"]
    RATE -->|Red 150-180| X2["2x delay"]
    RATE -->|Critical > 180| X3["3x delay"]

    style O fill:#e3f2fd,stroke:#2196F3
    style Q fill:#fff3e0,stroke:#FF9800
    style P fill:#fce4ec,stroke:#E91E63
    style C fill:#e8f5e9,stroke:#4CAF50
```

---

## 7. Follow-Up System (Ghosted Leads)

```mermaid
flowchart TD
    SCAN[Scan every 30min\nFind inactive convos\n24hrs+ no reply\n3+ messages] --> GHOST{Found\nghosted?}

    GHOST -->|No| WAIT([Wait 30min])
    GHOST -->|Yes| COUNT{How many\nfollow-ups sent?}

    COUNT -->|0| FU1[Schedule FU1\nCasual check-in\n'hey just following up']
    COUNT -->|1| FU2[Schedule FU2\nValue drop\n+24hrs]
    COUNT -->|2| FU3[Schedule FU3\nFinal touch\n+48hrs]
    COUNT -->|3| MARK[Mark as\nGHOSTED]

    FU1 --> PROCESS
    FU2 --> PROCESS
    FU3 --> PROCESS

    subgraph PROCESS["Process Due Follow-ups (every 5min)"]
        CHECK{Convo still\nactive?}
        CHECK -->|No replied| CANCEL([Cancel])
        CHECK -->|Yes still active| RATE{Rate limit\nok?}
        RATE -->|Critical| SKIP([Skip])
        RATE -->|Ok| SEND[Send follow-up\nvia Instagram]
    end

    style FU1 fill:#e3f2fd,stroke:#2196F3
    style FU2 fill:#fff3e0,stroke:#FF9800
    style FU3 fill:#fce4ec,stroke:#E91E63
    style MARK fill:#ffebee,stroke:#f44336
    style SEND fill:#e8f5e9,stroke:#4CAF50
```

---

## 8. Autoresearcher (Learning Loop)

```mermaid
flowchart TD
    TRIGGER([POST /research/run\nor scheduled]) --> PULL[Pull completed convos\nfrom Supabase]

    PULL --> SPLIT{Split by\noutcome}

    SPLIT --> WIN[Winners\noutcome = booked]
    SPLIT --> LOSE[Losers\noutcome = ghosted\nor not_interested]

    WIN --> ANALYZE[Claude Sonnet\nAnalyze patterns]
    LOSE --> ANALYZE

    ANALYZE --> INSIGHTS[Extract insights:\nBest openers\nOptimal pitch timing\nEffective objection responses\nIneffective patterns]

    INSIGHTS --> SAVE[Save to\nresearch/learnings.json]

    SAVE --> PROMPT[System prompt\nauto-loads learnings\n'WHAT WE'VE LEARNED WORKS']

    PROMPT --> BETTER([Next conversations\nuse improved strategy])

    BETTER -.->|More data| TRIGGER

    style ANALYZE fill:#e3f2fd,stroke:#2196F3
    style INSIGHTS fill:#fff3e0,stroke:#FF9800
    style SAVE fill:#e8f5e9,stroke:#4CAF50
    style BETTER fill:#e8f5e9,stroke:#4CAF50
```

---

## 9. Message Debounce (Anti-Spam)

```mermaid
flowchart TD
    M1([User sends\nmessage 1]) --> TIMER[Start 2s timer]
    TIMER --> WAIT{Another message\nwithin 2s?}

    WAIT -->|Yes| M2([Message 2 arrives]) --> COMBINE[Combine messages\nReset timer]
    COMBINE --> WAIT

    WAIT -->|No — timer expires| PROCESS[Process combined\nmessage as one\nSend one reply]

    style M1 fill:#e3f2fd,stroke:#2196F3
    style M2 fill:#e3f2fd,stroke:#2196F3
    style PROCESS fill:#e8f5e9,stroke:#4CAF50
```

---

## 10. Profile Personalization

```mermaid
flowchart TD
    DM([DM received]) --> CHECK{Real IG user?\nNot demo}
    CHECK -->|No| SKIP[Skip lookup]
    CHECK -->|Yes| FETCH[Fetch profile\nvia Graph API]

    FETCH --> CACHE{Cached?}
    CACHE -->|Yes| USE[Use cached data]
    CACHE -->|No| API[GET name + bio]

    API --> NAME{Real name?\nNot a gamertag}
    NAME -->|Adam| USE_NAME[Use naturally\n'yo Adam']
    NAME -->|xDarkLord99| SKIP_NAME[Skip name]

    API --> COUNTRY{Flag emoji\nin bio?}
    COUNTRY -->|🇬🇧| USE_COUNTRY[Confirm before\ncall link]
    COUNTRY -->|None| ASK[Ask timezone\nbefore sending link]

    style USE_NAME fill:#e8f5e9,stroke:#4CAF50
    style USE_COUNTRY fill:#e8f5e9,stroke:#4CAF50
```

---

## 11. Tech Stack

```mermaid
flowchart TB
    subgraph CLIENT["Per Client Config"]
        IG([Instagram DM])
        IGTOKEN[Access Token]
        VOICEID[ElevenLabs Voice]
        CONFIG[clients/name.json]
    end

    subgraph SERVER["AI Setter Pro — Node.js + Express"]
        FILTER[3-Tier Filter\n+ Lead Scoring]
        DEBOUNCE[Message Debounce]
        PHASE[Phase Detection]
        PROMPT[Phase-Based\nPrompt Builder]
        RATELIMIT[Rate Limiter\n200/hr protection]
        FOLLOWUP[Follow-Up\nScheduler]
        RESEARCHER[Autoresearcher\nLearning Loop]
    end

    subgraph APIS["External APIs"]
        HAIKU[Claude Haiku\nClassifier]
        SONNET[Claude Sonnet\nConversation AI]
        ELEVEN[ElevenLabs TTS]
        METAGRAPH[Instagram\nGraph API]
    end

    subgraph DATA["Data Layer"]
        SUPA[(Supabase\nConversations\nEvents\nFollow-ups\nPlaybooks)]
        LEARNINGS[research/\nlearnings.json]
        HISTORY[history/\nper-subscriber JSON]
    end

    IG --> METAGRAPH
    METAGRAPH -->|Webhook| FILTER
    FILTER -->|Ambiguous| HAIKU
    FILTER --> DEBOUNCE
    DEBOUNCE --> PHASE
    PHASE --> PROMPT
    PROMPT --> SONNET
    SONNET --> RATELIMIT
    RATELIMIT --> METAGRAPH
    RATELIMIT --> ELEVEN
    ELEVEN --> METAGRAPH
    METAGRAPH --> IG

    SONNET --> SUPA
    FOLLOWUP --> SUPA
    RESEARCHER --> SUPA
    RESEARCHER --> LEARNINGS
    LEARNINGS --> PROMPT
    SONNET --> HISTORY

    CONFIG --> PROMPT
    IGTOKEN --> METAGRAPH
    VOICEID --> ELEVEN

    style CLIENT fill:#e8f4f8,stroke:#2196F3
    style SERVER fill:#f5f5f5,stroke:#333
    style APIS fill:#fff8e1,stroke:#FFC107
    style DATA fill:#e0f2f1,stroke:#009688
```

---

## 12. Demo App Flow

```mermaid
flowchart TD
    VISITOR([Visitor opens demo]) --> SELECT[Select niche\n+ selling vehicle]
    SELECT --> TYPE[Type message\nor pick suggestion]
    TYPE --> API[POST /demo/demo\nwith niche + vehicle]

    API --> OVERRIDE[Apply niche config\nAudience / offers\nQualification / objections]
    OVERRIDE --> VEHICLE[Apply vehicle\ninstructions]
    VEHICLE --> PHASE[Detect phase\nfrom history]
    PHASE --> PROMPT[Build phase-based\nprompt]
    PROMPT --> CLAUDE[Claude Sonnet\ngenerates response]
    CLAUDE --> PARSE[Parse reply\n+ suggestions]
    PARSE --> DISPLAY[Display in\niPhone mockup]
    DISPLAY --> TYPE

    style SELECT fill:#e3f2fd,stroke:#2196F3
    style CLAUDE fill:#fff3e0,stroke:#FF9800
    style DISPLAY fill:#e8f5e9,stroke:#4CAF50
```

---

## How to View These Diagrams

1. **GitHub**: These render automatically in GitHub markdown
2. **Mermaid Live Editor**: Go to https://mermaid.live and paste any code block
3. **VS Code**: Install "Mermaid Preview" extension
