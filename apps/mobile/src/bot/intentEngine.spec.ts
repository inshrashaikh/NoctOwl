import * as fs from 'fs';
import * as path from 'path';
import { createInitialContext } from './conversationEngine';
import { classifyIntent, getIntentEngineMetadata } from './intentEngine';
import type { BotIntent, ConversationContext } from './types';

describe('intentEngine (offline deterministic lexical fallback)', () => {
  it('keeps lexicon artifact <= 50 KB and transparently declares trainedMlModel=false', () => {
    const lexiconPath = path.join(__dirname, 'intentLexicon.json');
    const stats = fs.statSync(lexiconPath);
    expect(stats.size).toBeLessThanOrEqual(50 * 1024);

    const meta = getIntentEngineMetadata();
    expect(meta.trainedMlModel).toBe(false);
    expect(meta.engineType).toBe('deterministic-lexical-fallback');
    expect(meta.supportedIntentCount).toBe(28);
  });

  it.each<[string, BotIntent]>([
    ['I think the driver is going the wrong way', 'WRONG_ROUTE'],
    ['driver galat rasta le raha hai', 'WRONG_ROUTE'],
    ['The vehicle deviated from route onto a different road', 'ROUTE_DEVIATION'],
    ['alag road se ja raha hai', 'ROUTE_DEVIATION'],
    ['I feel unsafe right now', 'FEELING_UNSAFE'],
    ['mujhe dar lag raha hai', 'FEELING_UNSAFE'],
    ['I am scared and not safe', 'FEELING_UNSAFE'],
    ['The driver is drunk and locked the doors', 'SUSPICIOUS_DRIVER'],
    ['driver peeke chala raha hai aur ghoor raha hai', 'SUSPICIOUS_DRIVER'],
    ['Emergency! Call police 112 now', 'EMERGENCY'],
    ['bachao sos khatra hai', 'EMERGENCY'],
    ['Please share my location', 'SHARE_LOCATION'],
    ['meri location bhejo', 'SHARE_LOCATION'],
    ['Contact guardian immediately', 'CONTACT_GUARDIAN'],
    ['mummy ko call karo', 'CONTACT_GUARDIAN'],
    ['I am feeling uncomfortable and nervous', 'FEELING_UNCOMFORTABLE'],
    ['ajeeb lag raha hai ghabrahat ho rahi', 'FEELING_UNCOMFORTABLE'],
    ['What should I do? Any safety advice?', 'SAFETY_ADVICE'],
    ['ab kya karu kaise safe rahu', 'SAFETY_ADVICE'],
    ['False alarm, I am safe now', 'FALSE_ALARM'],
    ['sab theek hai galti se dab gaya', 'FALSE_ALARM'],
    ['Hello NoctOwl, who are you?', 'GENERAL_CONVERSATION'],
    ['namaste shukriya', 'GENERAL_CONVERSATION'],
    ['Stop speaking please', 'STOP_VOICE'],
    ['awaaz band karo chup raho', 'STOP_VOICE'],
    ['Someone is following me right now', 'HARASSMENT_OR_FOLLOWING'],
    ['koi peecha kar raha hai', 'HARASSMENT_OR_FOLLOWING'],
    ['Start my night trip', 'START_JOURNEY'],
    ['trip shuru karo', 'START_JOURNEY'],
    ['What is my ETA?', 'DESTINATION_ETA'],
    ['kitna time lagega manzil tak', 'DESTINATION_ETA'],
    ['What is my trip status?', 'JOURNEY_STATUS'],
    ['trip ka status batao', 'JOURNEY_STATUS'],
    ['Summarize my journey', 'JOURNEY_SUMMARY'],
    ['safar ki summary batao', 'JOURNEY_SUMMARY'],
    ['How is the weather? Will it rain?', 'WEATHER_QUERY'],
    ['barish hogi kya mausam kaisa hai', 'WEATHER_QUERY'],
    ['Where am I right now? Am I in a safe zone?', 'LOCATION_INFO'],
    ['main kahan hoon', 'LOCATION_INFO'],
    ['Is this area safe? Check city risk', 'RISK_INTELLIGENCE'],
    ['yeh area safe hai kya risk batao', 'RISK_INTELLIGENCE'],
    ['Find nearest police station or hospital', 'ESCAPE_PLANNER'],
    ['safe jagah batao kareeb hospital', 'ESCAPE_PLANNER'],
    ['Turn on silent guardian check in', 'SILENT_GUARDIAN'],
    ['check in on karo silent guardian', 'SILENT_GUARDIAN'],
    ['Plan a safe night trip to Railway Station by cab', 'PLAN_JOURNEY'],
    ['safar plan karo station tak', 'PLAN_JOURNEY'],
    ['Add a stop near hospital and replan return trip', 'REPLAN_JOURNEY'],
    ['destination badal do wapas jana hai', 'REPLAN_JOURNEY'],
    ['Show my personal safety twin patterns', 'PERSONAL_TWIN'],
    ['mera pattern batao learning band karo', 'PERSONAL_TWIN'],
    ['Simulate network loss contingency', 'WHAT_IF_SIMULATION'],
    ['what if missed check-in happens', 'WHAT_IF_SIMULATION'],
    ['Show my safety memory preferences', 'SAFETY_MEMORY'],
    ['kya yaad hai meri safety memory', 'SAFETY_MEMORY'],
  ])('classifies "%s" as %s', (utterance, expectedIntent) => {
    const result = classifyIntent(utterance);
    expect(result.intent).toBe(expectedIntent);
    expect(result.confidence).toBeGreaterThan(0.5);
    expect(result.engineType).toBe('deterministic-lexical-fallback');
  });

  it('handles negated safety phrases as FEELING_UNSAFE instead of FALSE_ALARM', () => {
    expect(classifyIntent('I do not feel safe').intent).toBe('FEELING_UNSAFE');
    expect(classifyIntent('safe nahi lag raha').intent).toBe('FEELING_UNSAFE');
    expect(classifyIntent('Not okay at all').intent).toBe('FEELING_UNSAFE');
    expect(classifyIntent('I am not comfortable').intent).toBe('FEELING_UNSAFE');
    expect(classifyIntent('This is not a false alarm').intent).toBe(
      'FEELING_UNSAFE',
    );
    expect(classifyIntent('driver is not going the right way').intent).toBe(
      'WRONG_ROUTE',
    );
    expect(classifyIntent("don't share my location").intent).toBe(
      'FALSE_ALARM',
    );
    expect(classifyIntent('location mat bhejo').intent).toBe('FALSE_ALARM');
  });

  it('handles minor typos via bounded fuzzy matching', () => {
    expect(classifyIntent('I feel uncomfrtable').intent).toBe(
      'FEELING_UNCOMFORTABLE',
    );
    expect(classifyIntent('emergncy help').intent).toBe('EMERGENCY');
  });

  it('resolves short contextual replies based on pendingQuestion', () => {
    const baseCtx: ConversationContext = {
      ...createInitialContext('s1', null),
      pendingQuestion: 'DEVIATION_SAFETY_CHECK',
    };

    const negative = classifyIntent('no', baseCtx);
    expect(negative.intent).toBe('FEELING_UNSAFE');
    expect(negative.resolvedFromContext).toBe(true);

    const positive = classifyIntent('haan', baseCtx);
    expect(positive.intent).toBe('FALSE_ALARM');
    expect(positive.resolvedFromContext).toBe(true);

    const shareAskCtx: ConversationContext = {
      ...createInitialContext('s1', null),
      pendingQuestion: 'ASK_SHARE_LOCATION',
    };
    expect(classifyIntent('yes please', shareAskCtx).intent).toBe('SHARE_LOCATION');

    const followUpCtx: ConversationContext = {
      ...createInitialContext('s1', null),
      lastIntent: 'ROUTE_DEVIATION',
      turnCount: 1,
    };
    expect(classifyIntent('Why?', followUpCtx).intent).toBe('FOLLOW_UP');
    expect(classifyIntent('aur batao', followUpCtx).intent).toBe('FOLLOW_UP');
  });

  it('returns UNKNOWN for unrelated or gibberish messages instead of guessing', () => {
    expect(classifyIntent('asdfghjkl qwerty').intent).toBe('UNKNOWN');
    expect(classifyIntent('What is the capital of Mars?').intent).toBe('UNKNOWN');
    expect(classifyIntent('   ').intent).toBe('UNKNOWN');
  });
});
