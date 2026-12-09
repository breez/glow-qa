import dotenv from 'dotenv';

dotenv.config({ path: '.env', quiet: true });

/**
 * Where mainnet money may go in this run, as the safety lock sees it
 * (src/utils/safety.ts; docs/test-plan.md, "Where real money may go").
 * Printed at the start of every run that touches mainnet.
 */
export function printMoneyDestinations() {
  const set = (name) => !!process.env[name]?.trim();
  const on = (yes) => (yes ? 'on' : 'off');
  const crossChain = process.env.GLOW_CROSS_CHAIN_OK === '1';
  const lines = [
    'Where mainnet money may go in this run:',
    '  wallets A and B                              on',
    `  the tester's Lightning address                     ${set('GLOW_OWN_LN_ADDRESS') ? 'on' : 'off (not in .env)'}`,
    `  the tester's Bitcoin address                       ${set('GLOW_OWN_BTC_BC1Q') ? 'on' : 'off (not in .env)'}`,
    '  LNbits demo wallet (B27, ≤30 sats a run)     on',
    '  $cashapp (C76, 3 sats a payment)             on',
    `  the tester's Ethereum address (F30, F31, ≤$2)      ${on(crossChain && set('GLOW_OWN_USD_ETHEREUM'))}${crossChain ? '' : " (needs the tester's yes: GLOW_CROSS_CHAIN_OK=1)"}`,
    `  Send All to it (F32)                         ${on(crossChain && process.env.GLOW_CROSS_CHAIN_SEND_ALL_OK === '1')}${process.env.GLOW_CROSS_CHAIN_SEND_ALL_OK === '1' ? '' : ' (needs its own yes: GLOW_CROSS_CHAIN_SEND_ALL_OK=1)'}`,
  ];
  console.log(lines.join('\n') + '\n');
}
