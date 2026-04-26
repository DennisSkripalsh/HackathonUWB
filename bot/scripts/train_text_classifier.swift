#!/usr/bin/env swift
//
//  train_text_classifier.swift
//  Hestia — Text-risk model training (Mac-only, uses CreateML)
//
//  Trains two MLTextClassifier models from a curated synthetic corpus:
//    * TextRiskAIClassifier.mlmodel — labels: "ai" / "human"
//    * FraudIntentClassifier.mlmodel — labels: "fraud" / "legit"
//
//  Output models drop into TextRiskClassifier.swift's existing loader
//  without code changes. Input is raw String, output is a label
//  + labelProbabilities dict — exactly the format probabilityFromDictionaryOutput
//  / probabilityFromClassLabel already expects.
//
//  Run from repo root:
//      swift bot/scripts/train_text_classifier.swift
//
//  After training, compile to .mlmodelc and drop into the bundle:
//      xcrun coremlcompiler compile TextRiskAIClassifier.mlmodel app/ios/Hestia/Models
//      xcrun coremlcompiler compile FraudIntentClassifier.mlmodel app/ios/Hestia/Models
//

import Foundation
#if canImport(CreateML)
import CreateML
#else
#error("CreateML is macOS-only. Run this script on a Mac.")
#endif

// MARK: - AI-style corpus (label: "ai" vs "human")
//
// "ai" examples cover AI-assistant register, AI scam-call scripts, and
// chatbot openings — what we expect Whisper to transcribe when the bot is
// streaming TTS-generated speech.
// "human" examples cover natural conversational speech with disfluencies,
// contractions, fillers, slang, and emotional content.

let aiStyleSamples: [(text: String, label: String)] = [
    // --- ai ---
    ("Hello, how may I assist you today?", "ai"),
    ("Certainly, I can help with that.", "ai"),
    ("I understand your concern and I'm here to help.", "ai"),
    ("Let me assist you with your request.", "ai"),
    ("As an AI assistant, I can provide information on this topic.", "ai"),
    ("I apologize for any inconvenience this may have caused.", "ai"),
    ("Is there anything else I can help you with today?", "ai"),
    ("Please allow me a moment to process your request.", "ai"),
    ("I'd be happy to assist you with your inquiry.", "ai"),
    ("Thank you for reaching out. How can I be of service?", "ai"),
    ("I appreciate your patience while we resolve this matter.", "ai"),
    ("Allow me to clarify the situation for you.", "ai"),
    ("It is important to note that we take this matter seriously.", "ai"),
    ("I will do my best to provide a prompt resolution.", "ai"),
    ("Your call is important to us.", "ai"),
    ("Hello, this is your virtual assistant calling.", "ai"),
    ("This call is being made on behalf of customer service.", "ai"),
    ("To better serve you, please confirm your identity.", "ai"),
    ("For verification purposes, please state your full name.", "ai"),
    ("In order to proceed, I will need additional information.", "ai"),
    ("This is an automated call regarding your recent activity.", "ai"),
    ("Please listen carefully as our menu options have changed.", "ai"),
    ("Kindly provide your account number to continue.", "ai"),
    ("We have detected unusual activity on your account.", "ai"),
    ("This call may be recorded for quality assurance purposes.", "ai"),
    ("I have access to a wide range of information that may help.", "ai"),
    ("Let me break this down into clear steps for you.", "ai"),
    ("I'd like to walk you through the process.", "ai"),
    ("To summarize, the key points are as follows.", "ai"),
    ("Based on the information provided, I recommend the following.", "ai"),
    ("Please ensure that all required fields are completed.", "ai"),
    ("I will now transfer you to the appropriate department.", "ai"),
    ("Your request has been processed successfully.", "ai"),
    ("Please hold while I retrieve your account details.", "ai"),
    ("I am unable to disclose that information at this time.", "ai"),
    ("For your security, this session will time out shortly.", "ai"),
    ("Thank you for your understanding and cooperation.", "ai"),
    ("If you have any further questions, please do not hesitate to ask.", "ai"),
    ("I want to ensure your satisfaction with our service.", "ai"),
    ("It would be my pleasure to assist you with this matter.", "ai"),
    ("I'm sorry, but I cannot complete that request without verification.", "ai"),
    ("Your time is valuable to us and we appreciate your patience.", "ai"),
    ("Let me provide you with a comprehensive overview.", "ai"),
    ("Please be advised that the following terms apply.", "ai"),
    ("I would like to take a moment to address your concerns.", "ai"),
    ("Per our records, your most recent transaction was on the fifteenth.", "ai"),
    ("I will gladly look into that for you.", "ai"),
    ("Allow me to provide a detailed explanation.", "ai"),
    ("Our records indicate that your subscription is active.", "ai"),
    ("In order to better assist you, may I ask a few questions?", "ai"),
    ("Thank you for choosing our service.", "ai"),
    ("Please be assured that your information is handled securely.", "ai"),
    ("It would be helpful if you could provide additional details.", "ai"),
    ("I'm here to make this process as smooth as possible for you.", "ai"),
    ("To ensure accuracy, please verify the information I just provided.", "ai"),
    ("If you'd prefer, I can email you a summary of our conversation.", "ai"),
    ("This is a courtesy call regarding your recent inquiry.", "ai"),
    ("For your convenience, you may also access this online.", "ai"),
    ("Kindly hold the line while I look into that.", "ai"),
    ("I am committed to resolving this issue for you.", "ai"),
    ("In the event that we are disconnected, please call us back.", "ai"),
    ("I would like to take this opportunity to thank you.", "ai"),
    ("Please provide your one time passcode to verify your identity.", "ai"),
    ("Could you please confirm the last four digits of your social security number?", "ai"),
    ("I have important information regarding your account.", "ai"),
    ("This is a final notice regarding your outstanding balance.", "ai"),
    ("To prevent service interruption, please verify your billing information.", "ai"),
    ("I must inform you that immediate action is required.", "ai"),
    ("To process your refund, please provide your bank routing number.", "ai"),
    ("Excellent. Let me confirm the details once more.", "ai"),
    ("Wonderful. I will note that on your file.", "ai"),
    ("Of course. I can certainly take care of that for you.", "ai"),
    ("Please remain on the line for the next available agent.", "ai"),
    ("Thank you for verifying your identity. How may I help you today?", "ai"),
    ("Hello, am I speaking with the account holder?", "ai"),
    ("This call is regarding an urgent matter that requires your attention.", "ai"),
    ("I have been authorized to offer you a one time courtesy refund.", "ai"),
    ("In light of recent events, we are reaching out as a precaution.", "ai"),
    ("Please be advised that this is a time sensitive notification.", "ai"),
    ("I would be more than happy to assist with that today.", "ai"),
    ("Let me ensure I have understood your request correctly.", "ai"),
    ("It is my understanding that you are inquiring about the following.", "ai"),
    ("If you wouldn't mind, I'd like to confirm a few details.", "ai"),
    ("To better understand your needs, allow me to ask the following.", "ai"),
    ("Thank you for taking the time to speak with me.", "ai"),
    ("I want to take a moment to acknowledge your situation.", "ai"),
    ("It's wonderful to connect with you today.", "ai"),
    ("I am pleased to inform you that your application has been approved.", "ai"),
    ("Unfortunately, I am unable to process that request at this time.", "ai"),
    ("To safeguard your account, additional verification is required.", "ai"),
    ("As a valued customer, you have been selected for an exclusive offer.", "ai"),
    ("Please carefully review the information before proceeding.", "ai"),
    ("If everything looks correct, please confirm to continue.", "ai"),
    ("Hi there. I'm calling to follow up regarding your recent purchase.", "ai"),
    ("Thank you for your continued loyalty to our company.", "ai"),
    ("Hello. May I have your full name and date of birth, please?", "ai"),
    ("I assure you that this matter will be resolved promptly.", "ai"),
    ("Please remain calm. I am here to walk you through the next steps.", "ai"),
    ("In conclusion, the most appropriate course of action is the following.", "ai"),
    ("Please allow me to summarize the information we have just discussed.", "ai"),
    ("I understand this may be frustrating. Let me do my best to help.", "ai"),
    ("It would be my privilege to address any remaining concerns you have.", "ai"),
    ("To clarify, the next step in the process is the following.", "ai"),
    ("Please ensure that you have a pen and paper ready before we proceed.", "ai"),

    // --- human ---
    ("hey what's up man", "human"),
    ("oh hey, didn't think you'd actually call", "human"),
    ("yeah uh hold on a sec, the dog is going crazy", "human"),
    ("nah I can't make it tonight, sorry", "human"),
    ("what? say that again, I couldn't hear you", "human"),
    ("oh come on, are you kidding me right now", "human"),
    ("dude that's hilarious", "human"),
    ("alright cool, see you Saturday then", "human"),
    ("um yeah so like, I was thinking about that thing", "human"),
    ("you there? hello?", "human"),
    ("hold on, I gotta find my keys", "human"),
    ("sorry I missed your call earlier, I was at the gym", "human"),
    ("haha no way, that's crazy", "human"),
    ("ugh, this traffic is killing me", "human"),
    ("pick up some milk on the way home, would ya?", "human"),
    ("I'm running like ten minutes late, sorry", "human"),
    ("can you call me back in five? I'm in a meeting", "human"),
    ("oh wait, my phone's about to die", "human"),
    ("yeah I'll just text you the address", "human"),
    ("did you see the game last night? insane", "human"),
    ("nope, I have no idea what you're talking about", "human"),
    ("alright kiddo, time for bed", "human"),
    ("mom said dinner's at six, don't forget", "human"),
    ("I love you. tell dad I called", "human"),
    ("look, I just don't think this is gonna work out", "human"),
    ("can we please not do this right now", "human"),
    ("you're breaking up, I'll call you back", "human"),
    ("oh shoot, I forgot it was today", "human"),
    ("yeah no worries, take your time", "human"),
    ("damn, that sucks. you okay?", "human"),
    ("kinda, not really, I dunno", "human"),
    ("just give me a sec, I'm putting you on speaker", "human"),
    ("alright I'll see you in like twenty", "human"),
    ("we're outside, where are you?", "human"),
    ("oh that's so weird, mine does the same thing", "human"),
    ("listen, I gotta run, my boss is calling", "human"),
    ("yeah totally, sounds good", "human"),
    ("are you serious? no way", "human"),
    ("man I'm so tired today", "human"),
    ("hey hon, I'm heading home now", "human"),
    ("can you grab the kids from soccer? I'm stuck at work", "human"),
    ("I think I left my charger at your place", "human"),
    ("did the package come yet?", "human"),
    ("yeah it just got here, like ten minutes ago", "human"),
    ("ugh my back is killing me today", "human"),
    ("hey man congrats on the new job", "human"),
    ("nah dude, I'm out, way too expensive", "human"),
    ("you watching the show tonight?", "human"),
    ("haven't started it yet, no spoilers please", "human"),
    ("god, my mom is driving me nuts", "human"),
    ("seriously? after all that?", "human"),
    ("yeah well, what can ya do", "human"),
    ("I'm just gonna head straight there from work", "human"),
    ("okay love you, bye", "human"),
    ("alright cool, talk to you later", "human"),
    ("wait what, you're getting married?", "human"),
    ("when did this even happen?", "human"),
    ("dude I'm so happy for you, that's awesome", "human"),
    ("hold on the baby's crying, gimme a sec", "human"),
    ("yeah I'll figure it out, don't worry about it", "human"),
    ("ehh I dunno, maybe", "human"),
    ("haha shut up, you would totally do the same", "human"),
    ("oh by the way, did you ever hear back from him?", "human"),
    ("nope, ghost city", "human"),
    ("wow okay, that's rough buddy", "human"),
    ("hey it's me, can you hear me okay?", "human"),
    ("there's like zero signal up here", "human"),
    ("alright I gotta hop, dinner's burning", "human"),
    ("you home? I'm pulling up", "human"),
    ("ugh fine, I'll be there in twenty", "human"),
    ("did you eat already or you wanna grab something", "human"),
    ("I'm starving man", "human"),
    ("text me the address again, I lost it", "human"),
    ("nah it's all good, no worries", "human"),
    ("you're the best, thanks so much", "human"),
    ("alright peace, talk later", "human"),
    ("oh god my battery is at four percent", "human"),
    ("hey what'd the doctor say?", "human"),
    ("eh, nothing too bad, just gotta take it easy for a bit", "human"),
    ("dude my car's making a weird noise again", "human"),
    ("yeah I'll come look at it this weekend", "human"),
    ("listen babe I gotta go, the boss is staring at me", "human"),
    ("okay love ya bye", "human"),
    ("yo where you at?", "human"),
    ("just got off the highway, like five min", "human"),
    ("alright cool I'll wait outside", "human"),
    ("man what a day, I'm beat", "human"),
    ("yeah me too, I just want to crash", "human"),
    ("you ever heard back from that landlord?", "human"),
    ("nope nothing, sketchy as hell", "human"),
    ("oh dude, you gotta try this place, it's so good", "human"),
    ("yeah maybe next week, I'm broke right now", "human"),
    ("so my mom called and like, she was crying", "human"),
    ("oh no, what happened? is everything okay?", "human"),
    ("yeah I think so, just a long story", "human"),
    ("alright well call me later if you want to talk", "human"),
    ("for real though, you should come over Saturday", "human"),
    ("what? I can barely hear you", "human"),
    ("hold on, let me move outside", "human"),
    ("there, better?", "human"),
    ("yeah way better, what were you saying?", "human"),
    ("nothing, never mind, I forgot", "human"),
    ("you're so dumb sometimes I swear", "human"),
    ("haha okay love you too, bye", "human"),
]

// MARK: - Fraud-intent corpus (label: "fraud" vs "legit")
//
// "fraud" examples cover scam tropes: IRS/Social Security impersonation,
// bank phishing, gift-card scams, tech-support scams, romance scams,
// urgency/secrecy pressure, wire-transfer asks.
// "legit" covers normal phone interactions: family, work, scheduling,
// genuine customer service.

let fraudSamples: [(text: String, label: String)] = [
    // --- fraud ---
    ("This is the IRS calling about a warrant for your arrest.", "fraud"),
    ("There is a federal warrant out for your social security number.", "fraud"),
    ("Your social security number has been suspended due to suspicious activity.", "fraud"),
    ("We need you to verify your account immediately to avoid suspension.", "fraud"),
    ("There has been suspicious activity on your bank account.", "fraud"),
    ("Please confirm your one time passcode to secure your account.", "fraud"),
    ("Send me your routing number so we can issue your refund.", "fraud"),
    ("You need to wire transfer the funds within the next hour.", "fraud"),
    ("Please purchase Apple gift cards and give me the codes.", "fraud"),
    ("We need you to buy Google Play gift cards to settle the balance.", "fraud"),
    ("Read me the numbers on the back of the gift card.", "fraud"),
    ("Your computer has been infected with a serious virus.", "fraud"),
    ("I need you to grant me remote access to your computer.", "fraud"),
    ("Please install this software so I can fix your machine.", "fraud"),
    ("This is Microsoft technical support. Your system is compromised.", "fraud"),
    ("If you don't act now, you will face legal action.", "fraud"),
    ("This is your final notice before we contact local authorities.", "fraud"),
    ("Stay on the line, do not hang up under any circumstances.", "fraud"),
    ("Please do not hang up. This is a federal investigation.", "fraud"),
    ("Keep this confidential. Do not discuss with anyone.", "fraud"),
    ("Do not tell your bank what you are doing. They will block it.", "fraud"),
    ("If you tell anyone, the investigation will be compromised.", "fraud"),
    ("This is time sensitive. We need you to act immediately.", "fraud"),
    ("You have ten minutes to comply or your assets will be frozen.", "fraud"),
    ("Failure to comply will result in immediate arrest.", "fraud"),
    ("Officers are on their way to your location right now.", "fraud"),
    ("Please confirm your bank account number and routing number.", "fraud"),
    ("Give me the security code on the back of your card.", "fraud"),
    ("I need the three digit CVV from your credit card.", "fraud"),
    ("Provide your full date of birth for verification.", "fraud"),
    ("Tell me your mother's maiden name to confirm your identity.", "fraud"),
    ("Can you read me the six digit code we just texted you?", "fraud"),
    ("Confirm the verification code you received via SMS.", "fraud"),
    ("This is your bank. We have flagged a fraudulent transaction.", "fraud"),
    ("To prevent further loss, transfer your balance to a safe account.", "fraud"),
    ("We have set up a secure account where you should move your funds.", "fraud"),
    ("Please convert your funds to bitcoin and send to this wallet.", "fraud"),
    ("This is the Social Security Administration. Your number is being suspended.", "fraud"),
    ("Press one now to speak to an officer about this matter.", "fraud"),
    ("You have unpaid back taxes that must be paid today.", "fraud"),
    ("If you do not pay immediately, we will revoke your driver's license.", "fraud"),
    ("Federal agents have been dispatched to your home.", "fraud"),
    ("There is a lien on your property due to unpaid taxes.", "fraud"),
    ("Your Amazon account has been used to make unauthorized purchases.", "fraud"),
    ("To dispute these charges, press one or stay on the line.", "fraud"),
    ("Your Netflix subscription is about to be canceled. Confirm your payment info.", "fraud"),
    ("This is to inform you that your warranty is about to expire.", "fraud"),
    ("Please provide your credit card number to renew your warranty.", "fraud"),
    ("Hi grandma, it's me. I'm in trouble and I need money fast.", "fraud"),
    ("I was in an accident and I need bail money right away.", "fraud"),
    ("Please don't tell mom and dad. I just need your help.", "fraud"),
    ("Send the money via Western Union to this address.", "fraud"),
    ("Please go to CVS and buy gift cards totaling five hundred dollars.", "fraud"),
    ("Your loved one has been arrested. Bail must be posted immediately.", "fraud"),
    ("This is the Department of Justice. You are under investigation.", "fraud"),
    ("To resolve this matter, you must transfer the funds today.", "fraud"),
    ("If you do not respond, your accounts will be frozen by tonight.", "fraud"),
    ("Confirm your address so we can send the package securely.", "fraud"),
    ("Please verify your account with your username and password.", "fraud"),
    ("I need you to share your screen so I can guide you.", "fraud"),
    ("Type the code I am sending you into the password field.", "fraud"),
    ("This is fraud prevention. We see charges that aren't yours.", "fraud"),
    ("To reverse the charges, we need full account access.", "fraud"),
    ("You won a lottery prize. To claim it, pay the processing fee.", "fraud"),
    ("Congratulations, you have been selected for a free vacation. Pay only the taxes.", "fraud"),
    ("To release your winnings, we require a small upfront fee.", "fraud"),
    ("If you don't act in the next five minutes, the offer will expire.", "fraud"),
    ("Your package could not be delivered. Click the link to reschedule.", "fraud"),
    ("Please verify the last four digits of your social security number.", "fraud"),
    ("This is urgent. We need to act immediately to protect your money.", "fraud"),
    ("Don't tell anyone, especially not your bank teller, about this transfer.", "fraud"),
    ("You are not allowed to discuss this with family or friends.", "fraud"),
    ("Sir, this is a matter of national security. Comply immediately.", "fraud"),
    ("You have been chosen for an exclusive cryptocurrency investment.", "fraud"),
    ("Send the funds to this wallet address to secure your position.", "fraud"),
    ("This is your last warning before law enforcement gets involved.", "fraud"),
    ("Provide your bank login and we'll help you secure your account.", "fraud"),
    ("Tell me what your account balance is so we know how much to transfer.", "fraud"),

    // --- legit ---
    ("Hey grandma, just calling to check in. How are you feeling?", "legit"),
    ("Hi mom, I'll be over for dinner around six. Want me to bring anything?", "legit"),
    ("Doctor's office calling to confirm your appointment on Tuesday at three.", "legit"),
    ("Hi this is Dr. Patel's office, just confirming your visit tomorrow.", "legit"),
    ("Hey it's the dentist, your cleaning is at ten thirty on Thursday.", "legit"),
    ("Just calling to remind you of your hair appointment Friday afternoon.", "legit"),
    ("Hi this is the school nurse, your son is feeling under the weather.", "legit"),
    ("Hey it's the principal's office, just checking in about Sarah's absence.", "legit"),
    ("Your prescription is ready for pickup at the pharmacy.", "legit"),
    ("This is CVS Pharmacy, your prescription has been refilled and is ready.", "legit"),
    ("Hi this is the auto shop, your car is ready for pickup.", "legit"),
    ("Hey, the mechanic called, said it's just a minor brake issue.", "legit"),
    ("Hi honey, did you remember to pick up the dry cleaning?", "legit"),
    ("Hey babe, what time were you thinking for dinner tonight?", "legit"),
    ("Mom called, she wants you to call her back when you have a sec.", "legit"),
    ("Hey did you see what Aunt Linda posted on Facebook? So funny.", "legit"),
    ("Just letting you know I'm running late, traffic is brutal.", "legit"),
    ("Hey honey, I'm grabbing groceries on the way home, need anything?", "legit"),
    ("This is your real estate agent, the inspection went well.", "legit"),
    ("Hi this is your loan officer, we received your documents.", "legit"),
    ("Hey it's the contractor, I'll be at the house around eight tomorrow.", "legit"),
    ("Hi, calling about scheduling the plumber to come out next week.", "legit"),
    ("This is John from the gym, just confirming your training session.", "legit"),
    ("Hey buddy, you up for a beer this weekend?", "legit"),
    ("Yo dude, what time should we head over Saturday?", "legit"),
    ("Hey did you ever finish that show I told you about?", "legit"),
    ("Hi this is the front desk, your delivery has arrived.", "legit"),
    ("Hello, this is the leasing office. Just confirming we received your rent.", "legit"),
    ("Hey it's HR, just letting you know your benefits enrollment closes Friday.", "legit"),
    ("This is your manager, can you swing by my office in ten?", "legit"),
    ("Hey can we move the meeting to four instead? Conflict came up.", "legit"),
    ("Hi calling from the dental insurance, your claim has been processed.", "legit"),
    ("This is your cable company, the technician will be there Tuesday.", "legit"),
    ("Hi this is Comcast, we're confirming your installation appointment.", "legit"),
    ("Hey it's me, what time were you planning to head out?", "legit"),
    ("Sorry I missed your call, I was in a meeting all afternoon.", "legit"),
    ("Hi this is Jamie from the daycare, your daughter has a slight fever.", "legit"),
    ("Hey teacher just called about Tommy's missing homework.", "legit"),
    ("This is the vet, just confirming Buddy's checkup tomorrow.", "legit"),
    ("Hey can you pick up the dog from the groomer on your way home?", "legit"),
    ("Hi, just calling to follow up on your interview last week.", "legit"),
    ("This is recruiting, we'd love to schedule a second round call.", "legit"),
    ("Hey, I noticed you haven't logged in for your training. Need help?", "legit"),
    ("Hi mom, just landed safely, I'll text you when I get to the hotel.", "legit"),
    ("Hey honey, the kids and I are at the park, when are you off?", "legit"),
    ("Hi this is the post office, you have a package ready for pickup.", "legit"),
    ("Hey did you see the email from Dad? Family reunion is on for July.", "legit"),
    ("This is Jenny from book club, are you coming on Wednesday?", "legit"),
    ("Hey neighbor, your dog got out, he's in our yard.", "legit"),
    ("Hi this is the plumber, I'm running about twenty minutes behind.", "legit"),
    ("This is the electrician, I'll be there at nine sharp tomorrow.", "legit"),
    ("Hi this is Sarah from accounting, just had a quick question on your expense report.", "legit"),
    ("Hey did the team lead respond to your message yet?", "legit"),
    ("Yeah it's me, I just wanted to say happy birthday.", "legit"),
    ("Mom, I made it to school, talk to you later.", "legit"),
    ("Hey it's your sister, you free to chat for a minute?", "legit"),
    ("Hi grandpa, just thinking about you, hope you're doing okay.", "legit"),
    ("Hey can you remind me what time the game starts?", "legit"),
    ("Hi this is the librarian, your hold is ready for pickup.", "legit"),
    ("Hey did you ever hear back from the landlord about the leak?", "legit"),
    ("Hi this is Kelly from the volunteer office, are you still on for Saturday?", "legit"),
    ("Hey honey love you, drive safe", "legit"),
    ("Yeah I'll call you when I land, getting on the plane now", "legit"),
    ("Just letting you know I made it home safe, talk tomorrow", "legit"),
    ("Hey it's your dad, give me a call when you get a chance", "legit"),
    ("Hi just checking in to see how the move is going", "legit"),
    ("Hey we're having pizza tonight, you wanna swing by", "legit"),
    ("This is the mortgage company, just had a question about your application", "legit"),
    ("Hi this is your loan servicer, your statement is ready online", "legit"),
    ("Hey just confirming you're picking up the kids from practice today", "legit"),
    ("Yeah I'm on my way, sorry I'm running late", "legit"),
    ("Hey did you book the Airbnb yet for the trip?", "legit"),
    ("Hi this is your travel agent, your booking is all set", "legit"),
    ("Yo did you ever get those concert tickets?", "legit"),
    ("Hey honey just FYI I'm having lunch with mom tomorrow", "legit"),
    ("Hey grandpa called he wants to know about Christmas plans", "legit"),
    ("Just wanted to say I love you, have a good day", "legit"),
    ("Hi this is your accountant, we should meet to go over your taxes", "legit"),
    ("Hey it's me from book club, are you bringing the wine again?", "legit"),
    ("Hi this is Megan from the office, I'll send you the file in a sec", "legit"),
    ("Hey are you free this weekend, the family wants to do brunch", "legit"),
    ("Yeah I can do Sunday morning, what time were you thinking?", "legit"),
    ("Hey wait did you remember to feed the cat?", "legit"),
    ("Hi just confirming you're still on for the carpool tomorrow morning", "legit"),
    ("Hey can you give the dog his medicine before you leave?", "legit"),
    ("Hi this is school transportation, the bus is running fifteen minutes late", "legit"),
    ("Hey honey, we ran out of milk again, can you grab some?", "legit"),
    ("Yeah no problem, I'll stop on the way", "legit"),
    ("Hi this is your insurance company following up on the claim you filed", "legit"),
    ("Hey did you get the email from the HOA about the pool?", "legit"),
    ("Hi this is Maria from the salon, can we move you to four instead of three?", "legit"),
    ("Hey I just heard about Aunt Susan, how is she doing?", "legit"),
    ("Hi this is the bookstore, the book you ordered came in", "legit"),
    ("Hey thanks again for helping me move last weekend", "legit"),
    ("Yeah no worries, anytime, that's what friends are for", "legit"),
    ("Hi just calling because the kids forgot their lunchboxes", "legit"),
    ("Hey can I borrow your ladder this weekend? I'm cleaning the gutters", "legit"),
    ("Hi this is the field trip coordinator, just need a permission slip", "legit"),
    ("Hey just checking in, hope you had a good day at work", "legit"),
    ("Yeah it was alright, kinda long but I'm home now", "legit"),
    ("Hi this is the alumni office, we'd love to invite you to the reunion", "legit"),
    ("Hey honey just a heads up, the dog made a mess again", "legit"),
]

// MARK: - Training pipeline

let cwd = FileManager.default.currentDirectoryPath
let aiOutputURL = URL(fileURLWithPath: "\(cwd)/TextRiskAIClassifier.mlmodel")
let fraudOutputURL = URL(fileURLWithPath: "\(cwd)/FraudIntentClassifier.mlmodel")

func train(
    name: String,
    samples: [(text: String, label: String)],
    output: URL
) throws {
    print("\n=== Training \(name) ===")
    print("  total samples: \(samples.count)")
    let counts = Dictionary(grouping: samples, by: { $0.label }).mapValues { $0.count }
    for (label, count) in counts.sorted(by: { $0.key < $1.key }) {
        print("    label '\(label)': \(count)")
    }

    let texts = samples.map { $0.text }
    let labels = samples.map { $0.label }
    let table = try MLDataTable(dictionary: ["text": texts, "label": labels])
    let (trainingTable, validationTable) = table.randomSplit(by: 0.85, seed: 42)

    let classifier = try MLTextClassifier(
        trainingData: trainingTable,
        textColumn: "text",
        labelColumn: "label"
    )
    print("  training error: \(String(format: "%.4f", classifier.trainingMetrics.classificationError))")
    print("  validation error: \(String(format: "%.4f", classifier.validationMetrics.classificationError))")

    let evaluation = classifier.evaluation(on: validationTable, textColumn: "text", labelColumn: "label")
    print("  evaluation error: \(String(format: "%.4f", evaluation.classificationError))")

    let metadata = MLModelMetadata(
        author: "Hestia",
        shortDescription: "\(name) — short utterance text classifier (CreateML, raw text input)",
        version: "1.0"
    )
    try classifier.write(to: output, metadata: metadata)
    print("  wrote: \(output.path)")
}

do {
    try train(name: "TextRiskAIClassifier", samples: aiStyleSamples, output: aiOutputURL)
    try train(name: "FraudIntentClassifier", samples: fraudSamples, output: fraudOutputURL)
    print("\n✅ Training complete.")
    print("\nNext: compile to .mlmodelc and drop into the bundle directory:")
    print("  xcrun coremlcompiler compile \(aiOutputURL.lastPathComponent) app/ios/Hestia/Models")
    print("  xcrun coremlcompiler compile \(fraudOutputURL.lastPathComponent) app/ios/Hestia/Models")
} catch {
    fputs("ERROR: \(error)\n", stderr)
    exit(1)
}
