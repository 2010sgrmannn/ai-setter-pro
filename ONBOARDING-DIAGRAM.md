# AI Setter Pro — Onboarding Flowchart

Paste the code blocks below into https://mermaid.live to see the visual diagrams.

---

## 1. Full Onboarding Process

```mermaid
flowchart TD
    START([🎯 New Client]) --> COLLECT

    subgraph PHASE1["PHASE 1: Collect Info"]
        COLLECT[Collect from client:\nName, Brand, IG Login\nVoice Sample, Offers\nAudience, Testimonials\nObjections, Personality]
    end

    PHASE1 --> VOICE

    subgraph PHASE2["PHASE 2: Voice Cloning"]
        VOICE[Upload voice sample\nto ElevenLabs] --> VOICEID[Copy Voice ID\nTest in playground\nAdjust stability/similarity]
    end

    PHASE2 --> META

    subgraph PHASE3["PHASE 3: Meta Developer Setup"]
        META[Log into client's Facebook\ndevelopers.facebook.com/apps] --> CREATEAPP[Create App\nType: Business]
        CREATEAPP --> USECASE[Add use case:\nManage messaging &\ncontent on Instagram]
        USECASE --> PERMS[Verify permissions:\ninstagram_business_basic\ninstagram_business_manage_messages]
        PERMS --> TESTER[Add Instagram Tester\nClient accepts invite on IG]
        TESTER --> TOKEN[Generate Access Token\nCopy Token + Account ID]
        TOKEN --> EXTEND[Extend token to 60 days\nSet calendar reminder]
    end

    PHASE3 --> MC

    subgraph PHASE4["PHASE 4: ManyChat Setup"]
        MC[Create ManyChat account\nConnect client's Instagram] --> FIELDS[Create custom fields:\nreply_1 to reply_5\nlast_intent, show_booking]
        FIELDS --> FLOW[Build automation flow:\nTrigger → External Request\n→ Send Messages chain\n→ Booking condition]
    end

    PHASE4 --> CONFIG

    subgraph PHASE5["PHASE 5: Client Config"]
        CONFIG[Copy example.json\n→ clientname.json] --> FILL[Fill in:\nName, Brand, Personality\nVoice ID, IG Token\nOffers, Audience\nSocial Proof, Objections]
    end

    PHASE5 --> DEPLOY

    subgraph PHASE6["PHASE 6: Deploy"]
        DEPLOY{Where?}
        DEPLOY -->|Production| RAILWAY[Railway:\nPush to GitHub\nAdd env vars\nAuto-deploy]
        DEPLOY -->|Testing| NGROK[Ngrok:\nRun locally\nngrok http 3001]
        RAILWAY --> WEBHOOK[Update ManyChat\nwebhook URL]
        NGROK --> WEBHOOK
    end

    PHASE6 --> TEST

    subgraph PHASE7["PHASE 7: Test"]
        TEST[Send test messages:\nCasual, Emotional\nPrice question, Booking] --> VOICE_TEST[Verify voice notes\narrive at pitch moments]
        VOICE_TEST --> EDGE[Test edge cases:\nEmoji, Bot question\nNot interested]
    end

    PHASE7 --> LIVE

    subgraph PHASE8["PHASE 8: Go Live"]
        LIVE[Remove test triggers\nOpen to all messages] --> MONITOR[Monitor first\n10-20 conversations]
        MONITOR --> ADJUST[Adjust personality\noffers if needed\n/reload/clientname]
    end

    ADJUST --> DONE([✅ Client Live])

    style PHASE1 fill:#e8f4f8,stroke:#2196F3
    style PHASE2 fill:#e8f8e8,stroke:#4CAF50
    style PHASE3 fill:#fff3e0,stroke:#FF9800
    style PHASE4 fill:#fce4ec,stroke:#E91E63
    style PHASE5 fill:#f3e5f5,stroke:#9C27B0
    style PHASE6 fill:#e0f2f1,stroke:#009688
    style PHASE7 fill:#fff8e1,stroke:#FFC107
    style PHASE8 fill:#e8eaf6,stroke:#3F51B5
```

---

## 2. How a Message Flows Through the System

```mermaid
flowchart LR
    USER([👩 User sends DM]) --> MC[ManyChat\nTrigger fires]
    MC --> WEBHOOK[External Request\nPOST /webhook/clientId]

    WEBHOOK --> SERVER

    subgraph SERVER["AI Setter Pro Server"]
        LOAD[Load client config] --> CAT{Categorize\nMessage}

        CAT -->|Casual| CASUAL[Random casual reply\nNo AI, no voice]
        CAT -->|Potential| AI[Send to Claude AI\nwith client's prompt]
        CAT -->|Hot| AI

        AI --> REPLY[Generate reply\nClassify intent]

        REPLY --> VOICECHECK{Use voice?}
        VOICECHECK -->|Pitching offer| YES[Generate speech\nElevenLabs + ffmpeg]
        VOICECHECK -->|Closing deal| YES
        VOICECHECK -->|She's venting early| YES
        VOICECHECK -->|Random mid-convo 40%| YES
        VOICECHECK -->|No| TEXTONLY[Text only]

        YES --> IGSEND[Send voice note\nInstagram Graph API]
        IGSEND --> RETURN[Return reply_1 to reply_5\n+ intent + show_booking]
        TEXTONLY --> RETURN
        CASUAL --> RETURN
    end

    RETURN --> MCFLOW[ManyChat flow\nsends text messages]
    MCFLOW --> BOOKING{Show\nbooking?}
    BOOKING -->|Yes| LINK[Send booking\nlink/button]
    BOOKING -->|No| END([Done])
    LINK --> END

    style SERVER fill:#f5f5f5,stroke:#333
    style YES fill:#e8f5e9,stroke:#4CAF50
    style IGSEND fill:#e8f5e9,stroke:#4CAF50
```

---

## 3. Voice Note Decision Tree

```mermaid
flowchart TD
    MSG([AI generates reply]) --> P{Reply mentions\nprivate call, spots,\nor send details?}

    P -->|Yes| VOICE([🎙️ Send Voice Note])
    P -->|No| B{Booking link\nbeing shown?}

    B -->|Yes| VOICE
    B -->|No| V{She's venting AND\nreply is substantial AND\nmessage count ≤ 3?}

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

## 4. Conversation Phases

```mermaid
flowchart LR
    P1["PHASE 1\nAcknowledge +\nFirst Question\n(msg 1-2)"] --> P2["PHASE 2\nDig Deeper\nAsk follow-ups\n(msg 3-5)"]

    P2 --> P3["PHASE 3\nValidate +\nSeed the Offer\n(msg 5-7)\n🎙️ VOICE"]

    P3 --> P4["PHASE 4\nClose\nSend booking link\n(msg 7-10)\n🎙️ VOICE"]

    P1 -.->|She vents early| EARLYVOICE["🎙️ Empathy\nVoice Note"]
    P2 -.->|Random 40%| MIDVOICE["🎙️ Random\nVoice Note"]

    style P1 fill:#e3f2fd,stroke:#2196F3
    style P2 fill:#fff3e0,stroke:#FF9800
    style P3 fill:#fce4ec,stroke:#E91E63
    style P4 fill:#e8f5e9,stroke:#4CAF50
    style EARLYVOICE fill:#e8f5e9,stroke:#4CAF50
    style MIDVOICE fill:#e8f5e9,stroke:#4CAF50
```

---

## 5. Tech Stack Overview

```mermaid
flowchart TB
    subgraph CLIENT["Per Client"]
        IG([Instagram DM])
        MANYCHAT[ManyChat\nAutomation + Text]
        IGTOKEN[Instagram\nAccess Token]
        VOICEID[ElevenLabs\nCloned Voice]
        CONFIGFILE[clients/name.json\nOffers, Personality\nAudience, Objections]
    end

    subgraph SHARED["Shared Infrastructure"]
        SERVER[AI Setter Pro\nNode.js + Express]
        CLAUDE[Claude API\nSonnet]
        ELEVEN[ElevenLabs API\nTTS]
        FFMPEG[ffmpeg\nMP3 → MP4]
        METAGRAPH[Instagram\nGraph API]
    end

    subgraph MONITORING["Monitoring"]
        LOGS[BetterStack\nLogs + Alerts]
        AIRTABLE[Airtable\nKPI Dashboard]
    end

    IG --> MANYCHAT
    MANYCHAT --> SERVER
    SERVER --> CLAUDE
    SERVER --> ELEVEN
    ELEVEN --> FFMPEG
    FFMPEG --> METAGRAPH
    METAGRAPH --> IG
    MANYCHAT --> IG
    SERVER --> LOGS
    SERVER --> AIRTABLE

    CONFIGFILE --> SERVER
    IGTOKEN --> METAGRAPH
    VOICEID --> ELEVEN

    style CLIENT fill:#e8f4f8,stroke:#2196F3
    style SHARED fill:#f5f5f5,stroke:#333
    style MONITORING fill:#fff8e1,stroke:#FFC107
```

---

## How to View These Diagrams

1. **Mermaid Live Editor** (easiest): Go to https://mermaid.live — paste any code block above
2. **GitHub**: These render automatically in GitHub markdown
3. **VS Code**: Install "Mermaid Preview" extension
4. **Export as image**: Use mermaid.live → click "Download PNG/SVG"
