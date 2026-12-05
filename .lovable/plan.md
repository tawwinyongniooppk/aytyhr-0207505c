# Phase 2 Bonus Persistence — Live Verification Plan

## နယ်ပယ်နှင့် လက်ရှိအတည်ပြုချက်

- SQL Apply၊ Edge Function Deploy၊ Frontend Publish ကို ထပ်မလုပ်ပါ။ Staff Setup Permission Fix ကို မပြင်ပါ။
- ယခုလုပ်ဆောင်ခဲ့သည်မှာ Source၊ ရှိပြီးသား Test Definitions၊ Production ရှိ Phase 2 Database Function လေးခုနှင့် ဆက်စပ် Trigger ချိတ်ဆက်မှုကို Read-only ကြည့်ခြင်းသာ ဖြစ်သည်။ Tests ကို ထပ်မပြေးထားပါ။
- Production Function လေးခု၏ သတ်မှတ်ချက်များတွင် Phase 2 ပြင်ဆင်မှုများ ရှိနေကြောင်း အတည်ပြုနိုင်သည်။ Source ကိုကြည့်ခြင်းသည် Deploy လုပ်ထားသော Function ကို လက်တွေ့ run စမ်းသပ်ပြီးကြောင်း မဆိုလိုပါ။
- အောက်ပါ Read-only UI စမ်းသပ်ချက်များနှင့် Safe Tests များကို ယခု မလုပ်ဆောင်ရသေးပါ။
- Production Data၊ Staff ၉ ဦး၏ November/December Bonus မတူညီမှု၊ Historical Salary နှင့် bonus_transactions များကို မပြောင်းပါ။

## စမ်းသပ်ပတ်ဝန်းကျင် စည်းမျဉ်း

**Read-only Verification:** လက်ရှိတန်ဖိုးများကို SELECT ဖြင့်ကြည့်ခြင်း၊ Function သတ်မှတ်ချက်ကိုကြည့်ခြင်း၊ ခွင့်ပြုထားသော account ဖြင့် စာမျက်နှာဖွင့်/Refresh လုပ်ခြင်းသာ။ Save၊ Attendance Check-in/out၊ Approval၊ Reset ခလုတ်များ မနှိပ်ပါ။ Login အချိန် Notification Token Registration စသည့် background write ရှိနိုင်သောကြောင့် strict read-only အတွက် SELECT ကို ဦးစားပေးပြီး UI စမ်းသပ်မှုကို သီးခြားခွင့်ပြုချက်ဖြင့်သာ လုပ်မည်။

**Safe Test:** ပထမဦးစွာ Network ပိတ်ထားသော local mock tests၊ ထို့နောက် လိုအပ်ပါက Production နှင့် လုံးဝမချိတ်ဆက်သော သီးခြား test database/auth/function ပတ်ဝန်းကျင်။ စိတ်ကူးယဉ် staff နှင့် salary data သာသုံးမည်။ Production credentials၊ cron၊ push recipients မသုံးပါ။ Preview URL တစ်ခုသာ သို့မဟုတ် rollback transaction သာရှိခြင်းကို လုံခြုံသောပတ်ဝန်းကျင်ဟု မယူဆပါ။

Safe Test ရေးခြင်း/ပြေးခြင်းနှင့် သီးခြားပတ်ဝန်းကျင်ဖန်တီးခြင်းကို သင့်ခွင့်ပြုချက်မရမချင်း မလုပ်ပါ။ Plan အတည်ပြုခြင်းသည် Production Data ပြောင်းရန် ခွင့်ပြုချက်မဟုတ်ပါ။

## ၁။ Admin ပြောင်းထားသော Bonus သည် Refresh ပြီးနောက် တည်မြဲခြင်း

**Read-only Verification**
- ရွေးချယ်ခွင့်ပြုထားသော staff တစ်ဦး၏ `profiles.bonus_amount` နှင့် current-month `salaries.bonus` ကို သီးခြားမှတ်တမ်းတင်မည်။ Refresh ပြီးနောက် ပြန်ကြည့်၍ configured Bonus မပြောင်းကြောင်းနှင့် UI သည် သက်ဆိုင်ရာတန်ဖိုးကို ပြကြောင်း နှိုင်းယှဉ်မည်။ Save မနှိပ်ပါ။
- လက်ရှိ `sync_profile_bonus_amount()` သည် automation (`auth.uid()` မရှိ)၊ past/future month နှင့် Bonus မပြောင်းသော UPDATE ကို ကျော်သွားကြောင်း Source/DB definition ဖြင့် အတည်ပြုထားသည်။
- Read-only comparison က လက်ရှိတန်ဖိုးတည်မြဲမှုကိုသာ ပြနိုင်ပြီး ယခင် Admin Save အောင်မြင်ခဲ့ကြောင်း မသက်သေပြနိုင်ပါ။

**Safe Test / အောင်မြင်သတ်မှတ်ချက်**
- သီးခြားပတ်ဝန်းကျင်တွင် Admin က အခြား dummy staff ၏ current-month Bonus ကို `10003` သိမ်းပြီး Refresh/re-login လုပ်မည်။ Profile နှင့် monthly Bonus နှစ်ခုလုံး `10003` ဖြစ်ရမည်။
- Automation salary INSERT၊ Bonus မပြောင်းသော UPDATE၊ past/future-month salary write တို့နောက် Profile သည် `10003` အတိုင်း ရှိရမည်။ လက်ရှိ self-benefit protection ကို မပိတ်ပါ။

## ၂။ Bonus Amount = 0 ကို မှန်ကန်စွာ သိမ်းခြင်း

**Read-only Verification**
- ရှိပြီးသား zero-config staff ရှိလျှင်သာ Profile နှင့် Salary ကို SELECT ဖြင့်ကြည့်မည်။ မရှိလျှင် Production တွင် zero data ဖန်တီးမည်မဟုတ်ပါ။
- Input parser နှင့် fallback logic တွင် `0` ကို blank/missing ဟု မယူဆကြောင်း ရှိပြီးသား Source/Test definitions ဖြင့် စစ်ထားသည်။ လက်ရှိ zero ရှိခြင်းသည် zero Save flow ကို လက်တွေ့စမ်းပြီးခြင်းမဟုတ်ပါ။

**Safe Test / အောင်မြင်သတ်မှတ်ချက်**
- Dummy staff Bonus ကို `10003 → 0` Save/Refresh လုပ်ပြီး Profile နှင့် monthly Bonus နှစ်ခုလုံး `0` ဖြစ်ရမည်။
- `0` နှင့် missing/null configuration ကို ခွဲစမ်းမည်။ Zero ကို previous value သို့ fallback မလုပ်ရ။ Blank/negative/fraction input ကို လက်ရှိစည်းမျဉ်းအတိုင်း ပယ်ရမည်။

## ၃။ နောက်လ Salary Row တွင် Persistent Bonus မှ တန်ဖိုးယူခြင်း

**Read-only Verification**
- Live `seed_monthly_salaries()` သည် `profiles.bonus_amount` ကိုသုံးပြီး previous-month Bonus ကို မသုံးကြောင်း အတည်ပြုထားသည်။
- နောက်လ row ရှိပြီးသားဆိုလျှင်သာ configuration နှင့် နှိုင်းယှဉ်မည်။ မရှိလျှင် read-only ဖြင့် ဖန်တီးမှုအောင်မြင်ခြင်းကို အတည်မပြုနိုင်ပါ။ Production တွင် seeding RPC မခေါ်ပါ။

**Safe Test / အောင်မြင်သတ်မှတ်ချက်**
- Dummy A: previous-month Bonus `16000`၊ config `10003`၊ next-month row မရှိ။ Seed ပြီး next-month Bonus `10003` ဖြစ်ရမည်။
- Dummy B: previous-month Bonus `16000`၊ config `0`။ Next-month Bonus `0` ဖြစ်ရမည်။ Profile နှစ်ခု၏ config မပြောင်းရ။
- လနှစ်ခုကို Myanmar Standard Time ဖြင့် ခွဲပြီး test clock သာသုံးမည်။ Production date/time ကို မပြင်ပါ။

## ၄။ ရှိပြီးသား Salary Row ကို အလိုအလျောက် Overwrite မလုပ်ခြင်း

**Read-only Verification**
- Seed function ၏ `NOT EXISTS` နှင့် fallback ၏ missing-row branch များကို အတည်ပြုထားသည်။ Weekly Credit သည် existing monthly Bonus ကို ဦးစားပေးပြီး existing zero ကို ထိန်းထားသည်။
- “Overwrite မလုပ်ခြင်း” သည် existing Bonus/base ကို config ဖြင့်အစားမထိုးခြင်းဖြစ်သည်။ မူလ Attendance/Leave deduction စည်းမျဉ်းအရ current salary/deductions ပြောင်းနိုင်ခြင်းကို ဤစမ်းသပ်ချက်က မပယ်ဖျက်ပါ။

**Safe Test / အောင်မြင်သတ်မှတ်ချက်**
- Config `20000`၊ existing monthly Bonus `16000` နှင့် `0` cases နှစ်ခုကို စမ်းမည်။ Seed ပြန်ခေါ်ပြီး row/Bonus/base မပြောင်းရ၊ duplicate row မတိုးရ။
- Mock attendance/checkout/unpaid-leave paths တွင် existing salary ကိုပေး၍ Bonus field ကို INSERT/UPDATE ဖြင့် မအစားထိုးကြောင်း စစ်မည်။ မူလခွင့်ပြု deduction ပြောင်းလဲမှုကို သီးခြားထားမည်။

## ၅။ Missing Salary Row Fallback Bonus မှန်ခြင်း

**Read-only Verification**
- Attendance deduction၊ auto-checkout နှင့် unpaid-leave fallback သည် Profile Bonus ဖြင့် missing salary ကိုဖန်တီးကြောင်း Source/DB definition တွင် စစ်ထားသည်။ Staff Salary page သည် own-only salary-fields RPC ဖြင့် config ကိုဖတ်ပြီး row မရှိလျှင် display fallback သာလုပ်သည်။
- Weekly Credit missing-row fallback သည် Bonus တွက်ရန်ဖြစ်ပြီး Salary Row ကို ဖန်တီးသည့်လမ်းကြောင်း မဟုတ်ပါ။
- ရှိပြီးသား fallback Tests သည် payload/Source checks များသာဖြစ်ပြီး full Function/DB/UI integration မဟုတ်ပါ။

**Safe Test / အောင်မြင်သတ်မှတ်ချက်**
- Path တစ်ခုစီအတွက် config `24000` နှင့် `0` ကိုပေး၍ ဖန်တီးသည့် row ၏ Bonus သည် အတိအကျ ထိုတန်ဖိုး ဖြစ်ရမည်။ Missing-row simulation ကို local mock သို့မဟုတ် သီးခြား test DB တွင်သာလုပ်မည်။ Production salary ကို မဖျက်ပါ။
- Staff UI missing-row scenario တွင် display သည် config ကိုပြပြီး salary INSERT မလုပ်ကြောင်း Network mock ဖြင့် စစ်မည်။
- Unpaid-leave integration test ကို လက်ရှိ trigger ချိတ်ဆက်မှုအတိုင်း စမ်းပြီး Bonus မှန်ခြင်းနှင့် Profile မပြောင်းခြင်းကို စစ်မည်။ Trigger/Leave logic ကို မပြင်ပါ။

## ၆။ Auto Weekly Credit — 1 Unit နှင့် Floor Quarter

**Read-only Verification**
- Initial credit နှင့် backfill နှစ်ခုလုံး Source တွင် `unit_count: 1` နှင့် `Math.floor(totalBonus / 4)` ရှိကြောင်း အတည်ပြုထားသည်။
- ရှိပြီးသား record ကိုစစ်မည်ဆိုလျှင် Phase 2 deployment နောက်ပိုင်း record များကိုသာ စစ်မည်။ ယခု config နှင့် historical transaction amount မတူခြင်းကို အမှားဟု အလိုအလျောက် မသတ်မှတ်ပါ။ အချိန်တုန်းက monthly Bonus pot မသိလျှင် “အတည်မပြုနိုင်” ဟုရေးမည်။

**Safe Test / အောင်မြင်သတ်မှတ်ချက်**
- Initial/backfill နှစ်ခုလုံးတွင် Bonus `10003 → 2500`၊ `3 → 0`၊ `0 → 0`၊ `24000 → 6000` နှင့် `unit_count = 1` ဖြစ်ရမည်။
- Existing monthly Bonus `16000`၊ config `20000` ဆိုလျှင် Unit `4000` ဖြစ်ရမည်။ Existing monthly Bonus `0` ဆို Unit `0`၊ monthly row မရှိလျှင် config `20000` မှ Unit `5000` ဖြစ်ရမည်။ ဤကွာခြားမှုသည် existing row မ overwrite လုပ်ရန် ထိန်းထားသောလက်ရှိစည်းမျဉ်းဖြစ်သည်။
- အချိန်၊ task eligibility၊ assignment data ကို mock ဖြင့်သာပေးပြီး Production Weekly Credit Function မခေါ်ပါ။

## ၇။ Monthly Reset Seeding Failure ကို False Success မပြခြင်း

**Read-only Verification**
- လက်ရှိ Source တွင် seeding error ဖြစ်လျှင် HTTP `500`၊ `ok: false`၊ `reset_completed: true`၊ `seeding_completed: false` နှင့် error message ပြန်ပေးကြောင်း အတည်ပြုထားသည်။
- Reset နှင့် seeding သည် နှစ်ဆင့်ဖြစ်သည်။ Seeding failure သည် reset ကို rollback လုပ်ပြီးကြောင်း မဆိုလိုပါ။
- Production Monthly Reset၊ `force=1`၊ `monthly_reset_for()` နှင့် seeding RPC တို့ကို စမ်းရန် မခေါ်ပါ။

**Safe Test / အောင်မြင်သတ်မှတ်ချက်**
- Network ပိတ်ထားသော Function mock test တွင် MMT month-end clock၊ reset RPC success၊ seeding RPC failure ကိုတုပမည်။ အထက်ပါ `500`/false/partial-completion fields အတိအကျရရမည်၊ success response မထွက်ရ။
- Reset RPC failure ဖြစ်လျှင် seeding မခေါ်ရ၊ `ok: false` ဖြစ်ရမည်။ Both success case နှင့် non-month-end skipped case ကိုပါ ခွဲစမ်းမည်။ `skipped: true` ကို reset/seeding အောင်မြင်ခြင်းဟု မဖော်ပြရ။
- Production failure ကို တမင်မဖြစ်စေပါ။

## ရလဒ်တင်ပြမည့်ပုံစံနှင့် ရပ်ရန်စည်းမျဉ်း

အချက်တစ်ခုစီကို **Read-only evidence / Safe Test result / Live verified သို့မဟုတ် မစမ်းရသေး / ကန့်သတ်ချက်** ဟူ၍ သီးခြားဖော်ပြမည်။ Mock pass ကို Production Live pass ဟု မသတ်မှတ်ပါ။

Safe Test တစ်ခုမအောင်မြင်လျှင် ထိုနေရာတွင် ရပ်ပြီး expected/actual/error ကိုသာ တင်ပြမည်။ Auto-fix၊ reconciliation၊ migration၊ deploy၊ publish၊ unrelated audit/refactor မလုပ်ပါ။ Production ကိုလုံးဝမထိဘဲ full write-flow Live Verification ကို အပြီးသတ်အတည်ပြုနိုင်မည်မဟုတ်ပါ။ သီးခြား test environment ရလဒ်နှင့် နောက်ပိုင်း သဘာဝအလျောက် production events ကို read-only စောင့်ကြည့်သည့်ရလဒ်ကို ခွဲထားမည်။