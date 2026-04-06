# AI Setter Pro — System Flowcharts

Paste the code blocks below into https://mermaid.live to see the visual diagrams. They also render automatically on GitHub.

---

## 1. How a DM Flows Through the System

```mermaid
flowchart TD
    USER([User sends DM\non Instagram]) --> WEBHOOK[Instagram sends\nwebhook to server]

    WEBHOOK --> ECHO{Is it an echo\nor non-text?}
    ECHO -->|Yes| SKIP([Ignore])
    ECHO -->|No| CLIENT{Find client\nby IG account}

    CLIENT -->|Not found| SKIP2([Ignore])
    CLIENT -->|Found| TRIGGER{Trigger keywords\nconfigured?}

    TRIGGER -->|Yes| KWCHECK{Message has\nkeyword or\nexisting convo?}
    KWCHECK -->|No| SKIP3([Ignore])
    KWCHECK -->|Yes| JUNK
    TRIGGER -->|No| JUNK

    JUNK{Junk message?\nStory reply / emoji\n/ lol / hey}
    JUNK -->|Yes + no history| SKIP4([Ignore\nSave rate limit])
    JUNK -->|No or has history| DEBOUNCE

    DEBOUNCE[Debounce 2s\nWait for more messages] --> COMBINE[Combine into\none message]

    COMBINE --> PROFILE[Fetch IG profile\nName + bio]
    PROFILE --> PROMPT[Build system prompt\nPersonality + offers\n+ profile context]
    PROMPT --> CLAUDE[Send to Claude API\nWith conversation history]
    CLAUDE --> REPLY[Parse reply\nExtract suggestions]

    REPLY --> VOICE{Send voice note?}
    VOICE -->|Pitching offer| TTS[ElevenLabs TTS\nGenerate audio]
    VOICE -->|Closing| TTS
    VOICE -->|Emotional + early| TTS
    VOICE -->|Random 40% mid-convo| TTS
    VOICE -->|No| TEXT

    TTS --> SEND_AUDIO[Send voice note\nvia Graph API]
    SEND_AUDIO --> TEXT

    TEXT[Send text with\ntyping delays] --> LINK{User confirmed\nwants link?}
    LINK -->|Yes| SEND_LINK[Send booking/checkout\nlink after delay]
    LINK -->|No| DONE([Done])
    SEND_LINK --> DONE

    style SKIP fill:#ffebee,stroke:#f44336
    style SKIP2 fill:#ffebee,stroke:#f44336
    style SKIP3 fill:#ffebee,stroke:#f44336
    style SKIP4 fill:#ffebee,stroke:#f44336
    style CLAUDE fill:#e3f2fd,stroke:#2196F3
    style TTS fill:#e8f5e9,stroke:#4CAF50
    style SEND_AUDIO fill:#e8f5e9,stroke:#4CAF50
```

---

## 2. Junk Message Filter (Rate Limit Protection)

```mermaid
flowchart TD
    MSG([Incoming DM]) --> STORY{Story reply?}
    STORY -->|Yes| JUNK([SKIP — junk])

    STORY -->|No| EMOJI{Pure emoji?\nNo actual text}
    EMOJI -->|Yes| JUNK

    EMOJI -->|No| SHORT{Under 3 chars\nand not a question?}
    SHORT -->|Yes| JUNK

    SHORT -->|No| REACTION{One-word reaction?\nlol / haha / bruh\nhey / nice / yo}
    REACTION -->|Yes| HISTORY{Already in\na conversation?}
    REACTION -->|No| PASS([PROCESS — potential lead])

    HISTORY -->|Yes| PASS
    HISTORY -->|No| JUNK

    style JUNK fill:#ffebee,stroke:#f44336
    style PASS fill:#e8f5e9,stroke:#4CAF50
```

---

## 3. Setter Framework — Conversation Flow

```mermaid
flowchart LR
    P1["PHASE 1\nAcknowledge\nAsk ONE question"] --> P2["PHASE 2\nDig deeper\nGet them talking\nabout their situation"]

    P2 --> P3["PHASE 3\nValidate\nSeed the offer\n🎙️ VOICE"]

    P3 --> P4["PHASE 4\nClose\nConfirm timezone\nSend link\n🎙️ VOICE"]

    P2 -.->|Not qualified| EXIT["Back off\ngracefully\nPlant seed\nfor later"]

    P1 -.->|Emotional early| EARLYVOICE["🎙️ Empathy\nVoice Note"]
    P2 -.->|Random 40%| MIDVOICE["🎙️ Random\nVoice Note"]

    style P1 fill:#e3f2fd,stroke:#2196F3
    style P2 fill:#fff3e0,stroke:#FF9800
    style P3 fill:#fce4ec,stroke:#E91E63
    style P4 fill:#e8f5e9,stroke:#4CAF50
    style EXIT fill:#f5f5f5,stroke:#999
    style EARLYVOICE fill:#e8f5e9,stroke:#4CAF50
    style MIDVOICE fill:#e8f5e9,stroke:#4CAF50
```

---

## 4. Message Debounce (Anti-Spam)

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

## 5. Profile Personalization

```mermaid
flowchart TD
    DM([DM received]) --> CHECK{Real IG user?\nNot a demo session}
    CHECK -->|No| SKIP[Skip lookup]
    CHECK -->|Yes| FETCH[Fetch profile\nvia Graph API]

    FETCH --> CACHE{Already cached?}
    CACHE -->|Yes| USE[Use cached data]
    CACHE -->|No| API[GET /user_id\nname + bio]

    API --> NAME{Real name?\nNot a gamertag}
    NAME -->|Yes — Adam| USE_NAME[Use name naturally\n'yo Adam']
    NAME -->|No — xDarkLord99| SKIP_NAME[Use 'there' instead]

    API --> COUNTRY{Flag emoji or\nlocation in bio?}
    COUNTRY -->|Yes — 🇬🇧| USE_COUNTRY[Confirm before\nsending call link\n'you're in the UK right?']
    COUNTRY -->|No| ASK_COUNTRY[Ask where they're\nbased before call\nfor timezone]

    style USE_NAME fill:#e8f5e9,stroke:#4CAF50
    style USE_COUNTRY fill:#e8f5e9,stroke:#4CAF50
    style ASK_COUNTRY fill:#fff3e0,stroke:#FF9800
```

---

## 6. Voice Note Decision Tree

```mermaid
flowchart TD
    MSG([AI generates reply]) --> P{Reply mentions\nprivate call / spots\nor send details?}

    P -->|Yes| VOICE([🎙️ Send Voice Note])
    P -->|No| B{Booking link\nbeing shown?}

    B -->|Yes| VOICE
    B -->|No| V{They're venting AND\nreply is substantial AND\nmessage count ≤ 3?}

    V -->|Yes| VOICE
    V -->|No| R{Message count 4-8\nAND substantial reply\nAND not sent random yet?}

    R -->|Yes| DICE{40% chance\nroll}
    R -->|No| TEXT([📝 Text Only])

    DICE -->|Hit| VOICE
    DICE -->|Miss| TEXT

    style VOICE fill:#e8f5e9,stroke:#4CAF50
    style TEXT fill:#e3f2fd,stroke:#2196F3
```

---

## 7. Tech Stack

```mermaid
flowchart TB
    subgraph CLIENT["Per Client Config"]
        IG([Instagram DM])
        IGTOKEN[Instagram\nAccess Token]
        VOICEID[ElevenLabs\nCloned Voice]
        CONFIGFILE[clients/name.json\nOffers / Personality\nAudience / Objections]
    end

    subgraph SERVER["AI Setter Pro — Node.js + Express"]
        JUNKFILTER[Junk Filter]
        DEBOUNCE[Message Debounce]
        PROFILELOOKUP[Profile Lookup\n+ Cache]
        PROMPTBUILDER[Dynamic Prompt\nBuilder]
        CONVERSATION[Conversation\nHistory Manager]
    end

    subgraph APIS["External APIs"]
        CLAUDE[Claude API\nSonnet]
        ELEVEN[ElevenLabs\nTTS API]
        METAGRAPH[Instagram\nGraph API]
    end

    IG --> METAGRAPH
    METAGRAPH -->|Webhook| JUNKFILTER
    JUNKFILTER --> DEBOUNCE
    DEBOUNCE --> PROFILELOOKUP
    PROFILELOOKUP --> PROMPTBUILDER
    PROMPTBUILDER --> CLAUDE
    CLAUDE --> CONVERSATION
    CONVERSATION --> ELEVEN
    CONVERSATION --> METAGRAPH
    METAGRAPH --> IG

    CONFIGFILE --> PROMPTBUILDER
    IGTOKEN --> METAGRAPH
    VOICEID --> ELEVEN

    style CLIENT fill:#e8f4f8,stroke:#2196F3
    style SERVER fill:#f5f5f5,stroke:#333
    style APIS fill:#fff8e1,stroke:#FFC107
```

---

## 8. Demo App Flow

```mermaid
flowchart TD
    VISITOR([Visitor opens demo]) --> SELECT[Select niche\n+ selling vehicle]
    SELECT --> TYPE[Type message\nor pick suggestion]
    TYPE --> API[POST /demo/demo\nwith niche + vehicle]

    API --> OVERRIDE[Apply niche config\nAudience / offers\nQualification / objections]
    OVERRIDE --> VEHICLE[Apply vehicle\ninstructions\nAnti-VSL / Pilot / etc]
    VEHICLE --> CLAUDE[Claude generates\nresponse]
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
