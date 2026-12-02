//+------------------------------------------------------------------+
//|                                            ApexEA_Template.mq5    |
//|   Paatik Apex EA template - (c) Paatik Worldwide                 |
//|                                                                  |
//|   Empty strategy EA with the APEX control hook already wired:    |
//|   PAUSE / SAFE_STOP / RESUME from the APEX app, fail-safe when   |
//|   APEX is unreachable, EA acknowledgement for "Confirmed by EA". |
//|                                                                  |
//|   Lines marked  // APEX: JANGAN buang  must never be removed.    |
//|   Write your strategy only inside the "YOUR STRATEGY HERE" parts.|
//|   Always open trades through OpenEntry() - never call trade.Buy/ |
//|   Sell/OrderSend anywhere else.                                  |
//+------------------------------------------------------------------+
#property copyright "(c) Paatik Worldwide"
#property version   "1.00"
#property description "Paatik Apex EA template (APEX hook included)"

#include <Trade\Trade.mqh>
#include <Apex\ApexEaHook.mqh>                      // APEX: JANGAN buang

#define APEX_EA_ID "PAATIK_APEX_TEMPLATE"          // APEX: tukar kepada ID unik EA anda (huruf besar, _)

//=== Standard inputs ===
input group "=== Dagangan ==="
input double InpLot          = 0.01;   // Lot tetap (guna jika InpRiskPct = 0)
input double InpRiskPct      = 0.0;    // Risiko % ekuiti setiap entri (0 = guna InpLot)
input int    InpStopLossPts  = 300;    // Stop loss (points)
input int    InpTakeProfitPts = 600;   // Take profit (points)
input ulong  InpMagic        = 770001; // Magic number (unik untuk setiap EA)
input int    InpSlippagePts  = 30;     // Slippage maksimum (points)

CTrade trade;

//+------------------------------------------------------------------+
int OnInit()
  {
   trade.SetExpertMagicNumber(InpMagic);
   trade.SetDeviationInPoints(InpSlippagePts);
   ApexHookInit(APEX_EA_ID, InpMagic);              // APEX: JANGAN buang
   EventSetTimer(1);                                // APEX: JANGAN buang (hook berjalan walaupun tiada tick)

   // ---------------- YOUR STRATEGY HERE: init (indicator handles etc.) ----------------

   // -----------------------------------------------------------------------------------
   return INIT_SUCCEEDED;
  }

void OnDeinit(const int reason)
  {
   EventKillTimer();
   // ---------------- YOUR STRATEGY HERE: release indicator handles ----------------
  }

void OnTimer()
  {
   ApexHookTick();                                  // APEX: JANGAN buang
   if(ApexSafeStopActive()) CancelOwnPendingOrders();   // APEX: JANGAN buang
  }

void OnTick()
  {
   ApexHookTick();                                  // APEX: JANGAN buang
   if(ApexSafeStopActive()) CancelOwnPendingOrders();   // APEX: JANGAN buang

   // 1. Manage open positions ALWAYS (also while PAUSED / SAFE_STOP):
   //    trailing, break-even, your own exits. Never blocked by APEX.
   ManagePositions();

   // 2. New entries: the gate inside OpenEntry() decides. Do not bypass it.
   // ---------------- YOUR STRATEGY HERE: signal ----------------
   int signal = 0;   // +1 = buy, -1 = sell, 0 = nothing
   // contoh: if(fastMA > slowMA) signal = 1;
   // ------------------------------------------------------------
   if(signal != 0 && CountOwnPositions() == 0) OpenEntry(signal > 0);
  }

//+------------------------------------------------------------------+
//| The ONLY place that opens a trade. Every new order goes through  |
//| the APEX gate first.                                             |
//+------------------------------------------------------------------+
bool OpenEntry(bool isBuy)
  {
   double lot = CalcLot();
   string why;
   if(!ApexEntriesAllowed(lot, why))                // APEX gate: JANGAN buang
     {
      Comment(why);
      return false;
     }
   Comment(ApexStatusText());
   double ask = SymbolInfoDouble(_Symbol, SYMBOL_ASK), bid = SymbolInfoDouble(_Symbol, SYMBOL_BID);
   double pt  = SymbolInfoDouble(_Symbol, SYMBOL_POINT);
   int    dg  = (int)SymbolInfoInteger(_Symbol, SYMBOL_DIGITS);
   double sl = 0, tp = 0;
   if(isBuy)
     {
      if(InpStopLossPts > 0)   sl = NormalizeDouble(ask - InpStopLossPts * pt, dg);
      if(InpTakeProfitPts > 0) tp = NormalizeDouble(ask + InpTakeProfitPts * pt, dg);
      return trade.Buy(lot, _Symbol, 0, sl, tp, APEX_EA_ID);
     }
   if(InpStopLossPts > 0)   sl = NormalizeDouble(bid + InpStopLossPts * pt, dg);
   if(InpTakeProfitPts > 0) tp = NormalizeDouble(bid - InpTakeProfitPts * pt, dg);
   return trade.Sell(lot, _Symbol, 0, sl, tp, APEX_EA_ID);
  }

// Pending orders follow the same rule: gate first. (Example - remove if unused.)
bool OpenPendingEntry(bool isBuy, double price)
  {
   double lot = CalcLot();
   string why;
   if(!ApexEntriesAllowed(lot, why)) { Comment(why); return false; }   // APEX gate: JANGAN buang
   double pt = SymbolInfoDouble(_Symbol, SYMBOL_POINT);
   int    dg = (int)SymbolInfoInteger(_Symbol, SYMBOL_DIGITS);
   double sl = InpStopLossPts > 0 ? NormalizeDouble(isBuy ? price - InpStopLossPts * pt : price + InpStopLossPts * pt, dg) : 0;
   double tp = InpTakeProfitPts > 0 ? NormalizeDouble(isBuy ? price + InpTakeProfitPts * pt : price - InpTakeProfitPts * pt, dg) : 0;
   return isBuy ? trade.BuyLimit(lot, price, _Symbol, sl, tp, ORDER_TIME_GTC, 0, APEX_EA_ID)
                : trade.SellLimit(lot, price, _Symbol, sl, tp, ORDER_TIME_GTC, 0, APEX_EA_ID);
  }

//+------------------------------------------------------------------+
double CalcLot()
  {
   double minL = SymbolInfoDouble(_Symbol, SYMBOL_VOLUME_MIN), maxL = SymbolInfoDouble(_Symbol, SYMBOL_VOLUME_MAX);
   double step = SymbolInfoDouble(_Symbol, SYMBOL_VOLUME_STEP);
   double lot = InpLot;
   if(InpRiskPct > 0 && InpStopLossPts > 0)
     {
      double tickVal = SymbolInfoDouble(_Symbol, SYMBOL_TRADE_TICK_VALUE), tickSize = SymbolInfoDouble(_Symbol, SYMBOL_TRADE_TICK_SIZE);
      double lossPerLot = InpStopLossPts * SymbolInfoDouble(_Symbol, SYMBOL_POINT) / tickSize * tickVal;
      if(lossPerLot > 0) lot = AccountInfoDouble(ACCOUNT_EQUITY) * InpRiskPct / 100.0 / lossPerLot;
     }
   if(step > 0) lot = MathFloor(lot / step) * step;
   return MathMax(minL, MathMin(maxL, lot));
  }

int CountOwnPositions()
  {
   int n = 0;
   for(int i = PositionsTotal() - 1; i >= 0; i--)
     {
      if(PositionGetTicket(i) == 0) continue;
      if(PositionGetString(POSITION_SYMBOL) == _Symbol && (ulong)PositionGetInteger(POSITION_MAGIC) == InpMagic) n++;
     }
   return n;
  }

void ManagePositions()
  {
   // ---------------- YOUR STRATEGY HERE: trailing / break-even / exits ----------------
   // Runs in every mode. APEX never closes your positions; SL/TP stay as set.
   // ------------------------------------------------------------------------------------
  }

// APEX SAFE_STOP: delete this EA's own pending orders (this symbol + magic). Positions are NOT touched.
void CancelOwnPendingOrders()                       // APEX: JANGAN buang
  {
   for(int i = OrdersTotal() - 1; i >= 0; i--)
     {
      ulong t = OrderGetTicket(i);
      if(t == 0) continue;
      if(OrderGetString(ORDER_SYMBOL) != _Symbol || (ulong)OrderGetInteger(ORDER_MAGIC) != InpMagic) continue;
      if(!trade.OrderDelete(t)) Print("APEX SAFE_STOP: gagal batal pending #", t, " (", trade.ResultRetcode(), ")");
     }
  }
//+------------------------------------------------------------------+
