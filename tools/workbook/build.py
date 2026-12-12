import json, subprocess
from openpyxl import Workbook
from openpyxl.styles import Font, PatternFill, Alignment, Border, Side
from openpyxl.worksheet.datavalidation import DataValidation
from openpyxl.comments import Comment

ARIAL='Arial'
H=Font(name=ARIAL,bold=True,color='FFFFFF',size=10); HF=PatternFill('solid',fgColor='1F2A37')
B=Font(name=ARIAL,size=10); BB=Font(name=ARIAL,size=10,bold=True); BLUE=Font(name=ARIAL,size=10,color='0000FF')
YEL=PatternFill('solid',fgColor='FFF59D'); GREY=PatternFill('solid',fgColor='F1F3F5')
thin=Side(style='thin',color='C9CED6'); BOX=Border(left=thin,right=thin,top=thin,bottom=thin)
WR=Alignment(wrap_text=True,vertical='top')
FMT={'flow':'0.0" pers/s per m"','pct':'0%','min':'0.0" min"','s':'0.0" s"','m':'0.00" m"','ms':'0.00" m/s"','h':'0" h"','n':'0.00','int':'0','perh':'0.00" /h"','permin':'0" /min"','text':'@','pm2':'0.0" pers/m²"'}

# build number from package.json, shown as 5.9 in the title and the file name
import os
_pkg=json.load(open(os.path.join(os.path.dirname(os.path.abspath(__file__)),'..','..','package.json')))
VER='.'.join(_pkg['version'].split('.')[:2])
wb=Workbook()
def sheet(title, widths):
    ws=wb.create_sheet(title)
    for i,w in enumerate(widths): ws.column_dimensions[chr(65+i)].width=w
    return ws
def header(ws,row,cols):
    for i,c in enumerate(cols):
        x=ws.cell(row=row,column=i+1,value=c); x.font=H; x.fill=HF; x.alignment=Alignment(wrap_text=True,vertical='center'); x.border=BOX
    ws.row_dimensions[row].height=30
conf=DataValidation(type='list',formula1='"High,Medium,Low"',allow_blank=True)

# ------------------------------------------------ Read me
rm=wb.active; rm.title='Read me'
rm.column_dimensions['A'].width=26; rm.column_dimensions['B'].width=100
lines=[
 (f'PaxTwin: parameters for review (v{VER})',None),
 ('Purpose','Every number the simulator assumes, with its default. Please put the value that is right for our airport in the yellow "Our value" column, and say where it comes from.'),
 ('How to fill in','Only edit the yellow cells (Our value, Source / note, Confidence). Leave a yellow cell empty to keep the default. The "Used" column shows what the simulator will use: your value if given, otherwise the default.'),
 ('Units','Shares are percentages (type 35%). Times are in the unit shown in the Unit column (s = seconds, min = minutes). Distances in metres.'),
 ('Confidence','High: measured here (time study, system timestamps, logs). Medium: estimated by someone who knows the process. Low: a guess or from another airport.'),
 ('Sheets','Global: day-wide settings. Units: process times, problem rates and breakdowns per kind of unit. Airlines: settings per airline (one column per airline). Venues: shops, food, toilets, lounge and passenger types. Targets: service level targets. Questions: open questions for experts.'),
 ('Methodology',f'Each row names the section of "PaxTwin: model and methodology (v{VER})" that explains how the value is used.'),
 ('Back into the simulator','In PaxTwin: File → Import parameters from experts (.xlsx). It reads the Key and Used columns of every sheet and the airline columns, and shows what changed before applying it.'),
 ('Do not change','The Key column (the simulator matches rows by it), sheet names and the header rows.'),
]
for i,(a,b) in enumerate(lines):
    r=i+1; ca=rm.cell(row=r,column=1,value=a); ca.font=Font(name=ARIAL,bold=True,size=14 if i==0 else 10); ca.alignment=WR
    if b: cb=rm.cell(row=r,column=2,value=b); cb.font=B; cb.alignment=WR; rm.row_dimensions[r].height=32
r=len(lines)+2
rm.cell(row=r,column=1,value='Example of a filled row').font=BB
ex=['Key','Parameter','Unit','Default','Our value','Used','Source / note','Confidence']
for i,c in enumerate(ex): x=rm.cell(row=r+1,column=1+i,value=c); x.font=H; x.fill=HF
vals=['showMean','Arrival before departure, mean','min',120,105,105,'Security timestamps vs boarding pass data, Jun–Aug 2026, 41,000 pax','High']
for i,v in enumerate(vals):
    x=rm.cell(row=r+2,column=1+i,value=v); x.font=B; x.border=BOX
    if i in (4,6,7): x.fill=YEL
for col,w in zip('CDEFGH',[10,10,11,10,48,12]): rm.column_dimensions[col].width=max(rm.column_dimensions[col].width or 0,w)
rm.cell(row=r+3,column=1,value='(This example row is only an illustration; it is not read by the simulator.)').font=Font(name=ARIAL,italic=True,size=9,color='5B6672')

COLS=['Key','Parameter','Meaning','Unit','Default','Our value','Used','Source / note','Confidence','Section']
WID=[22,30,52,8,11,11,11,40,12,9]
def table(ws, rows, start=2):
    header(ws,1,COLS); ws.freeze_panes='C2'; ws.add_data_validation(conf_ws:=DataValidation(type='list',formula1='"High,Medium,Low"',allow_blank=True))
    r=start
    for row in rows:
        if row[0]=='#':
            c=ws.cell(row=r,column=1,value=row[1]); c.font=BB
            for k in range(1,11): ws.cell(row=r,column=k).fill=GREY
            r+=1; continue
        key,name,meaning,unit,default,fmt,sec=row
        vals=[key,name,meaning,unit,default,None,f'=IF(ISBLANK(F{r}),E{r},F{r})',None,None,sec]
        for i,v in enumerate(vals):
            c=ws.cell(row=r,column=i+1,value=v); c.font=B; c.border=BOX; c.alignment=WR
        ws.cell(row=r,column=5).font=BLUE
        for k in (6,8,9): ws.cell(row=r,column=k).fill=YEL
        for k in (5,6,7): ws.cell(row=r,column=k).number_format=FMT[fmt]
        conf_ws.add(f'I{r}')
        r+=1
    for i,w in enumerate(WID): ws.column_dimensions[chr(65+i)].width=w
    return r

G=[('#','Demand and show-up'),
 ('demandScale','Demand scale','Multiplier on all passengers (1 = schedule as given)','×',1.0,'n','4'),
 ('upstreamMin','Time spent before this model starts','For a model of part of the airport (e.g. only the gate area): minutes departing passengers spend before they reach it (check-in, security, walk). 0 when the model starts at the kerb','min',0,'min','4'),
 ('days','Days to simulate','The schedule repeats each day (flights can be limited to some days); 1–14. Needed for overnight flights and, later, rostering','days',1,'int','4'),
 ('loadFactor','Load factor','Passengers ÷ seats when a flight has no passenger count (default for all airlines)','%',0.80,'pct','4'),
 ('groupDist.1','Parties of 1','Share of parties travelling alone','%',0.52,'pct','4'),
 ('groupDist.2','Parties of 2','Share of parties of two','%',0.28,'pct','4'),
 ('groupDist.3','Parties of 3','Share of parties of three','%',0.09,'pct','4'),
 ('groupDist.4','Parties of 4','Share of parties of four','%',0.08,'pct','4'),
 ('groupDist.5','Parties of 5','Share of parties of five (the five shares should add to 100%)','%',0.03,'pct','4'),
 ('backpackShare','Backpacks','People carrying a backpack','%',0.45,'pct','4'),
 ('trolleyShare','Trolleys','Base share of parties with hold bags using a trolley (×1.6 for groups, ×0.8 alone)','%',0.15,'pct','4'),
 ('showMean','Arrival before departure, mean','Mean time a party arrives at the terminal before departure','min',120,'min','4'),
 ('showSd','Arrival before departure, spread','Standard deviation of that time','min',30,'min','4'),
 ('ciOpen','Check-in opens','Before departure','min',150,'min','4, 11'),
 ('ciClose','Check-in closes','Before departure','min',40,'min','4, 11'),
 ('egateShare','E-gate use','EU passport holders who use e-gates when available','%',0.60,'pct','4'),
 ('prmShare','Reduced mobility','Passengers who must use lifts','%',0.02,'pct','3'),
 ('liftShare','Prefer lifts','Passengers who choose lifts over stairs and escalators','%',0.04,'pct','3'),
 ('#','Walking and queues'),
 ('walkSpeed','Walking speed','Free walking speed of an adult without luggage','m/s',1.25,'ms','3'),
 ('exitFlow','Flow through an exit door','Most people a door lets out each second, per metre of its width (RiMEA test 9: about 1.3 to 2)','pers/s per m',1.5,'flow','3'),
 ('exitSwitch','Look for another exit','Share of people who walk to a farther exit when theirs is jammed (RiMEA test 11)','%',0.40,'pct','3'),
 ('queueSpeed','Moving up in a queue','Top speed when the line moves','m/s',0.75,'ms','6'),
 ('gap','Gap in a queue','Distance kept to the person ahead','m',0.45,'m','6'),
 ('startGap','Gap before moving up','Gap that makes a waiting person step forward','m',0.45,'m','6'),
 ('reactMin','Reaction time, shortest','Before moving up in a queue','s',0.4,'s','6'),
 ('reactMax','Reaction time, longest','Before moving up in a queue','s',1.4,'s','6'),
 ('#','Airside'),
 ('needToilet','Toilet need','Base rate per hour of waiting (grows with time since arrival)','/h',0.28,'perh','8'),
 ('needFood','Food or coffee','Base rate per hour of waiting','/h',0.40,'perh','8'),
 ('needShop','Shopping','Base rate per hour of waiting','/h',0.45,'perh','8'),
 ('seatShare','Sit when seats are free','Parties that look for a seat','%',0.75,'pct','8'),
 ('personaMix.business','Business travellers','Share of passengers (families are set automatically)','%',0.15,'pct','8'),
 ('personaMix.leisure','Holidaymakers','Share of passengers','%',0.45,'pct','8'),
 ('personaMix.shopper','Keen shoppers','Share of passengers','%',0.15,'pct','8'),
 ('personaMix.budget','Budget travellers','Share of passengers','%',0.15,'pct','8'),
 ('personaMix.anxious','Nervous flyers','Share of passengers','%',0.10,'pct','8'),
 ('#','Exit paths'),
 ('exitPathFollow','Follow a drawn exit path','Share of passengers who keep to the airport\'s preferred route after desks and kiosks (each path can override)','%',0.75,'pct','6'),
 ('exitPathLeave','Leave the path part-way','Share of those following who cut across after a random point','%',0.15,'pct','6'),
 ('#','Women and men'),
 ('femaleShare','Women among passengers','Each person is a woman or a man; used for the ladies\' and gents\' toilets and the 3D figures','%',0.50,'pct','8'),
 ('toiletFemaleFactor','Toilet time, women vs men','How many times longer women stay in the toilets (studies: about 1.5)','×',1.5,'n','8'),
 ('escortShare','Parties with well-wishers','Departing parties accompanied into the terminal','%',0.20,'pct','8'),
 ('escortMax','Most well-wishers','Largest number accompanying one party','people',3,'int','8'),
 ('farewellMin','Goodbye, shortest','','min',1,'min','8'),
 ('farewellMax','Goodbye, longest','','min',4,'min','8'),
 ('#','Cost and income (module; placeholder defaults: replace with the airport\'s figures)'),
 ('module.finance.rateCheckin','Check-in / bag drop agent','Employer cost per staffed hour (wage, contributions, overhead)','€/h',28,'n','13'),
 ('module.finance.rateSecurity','Security screener','Employer cost per staffed hour','€/h',32,'n','13'),
 ('module.finance.staffPerLane','Screeners per open lane','X-ray operator, loader, body search …','people',4,'n','13'),
 ('module.finance.rateBoarding','Gate agent','Employer cost per staffed hour','€/h',28,'n','13'),
 ('module.finance.staffPerGate','Agents per boarding gate','','people',2,'n','13'),
 ('module.finance.ratePassport','Border police','0 when the state pays','€/h',0,'n','13'),
 ('module.finance.kioskDay','Bag tag kiosk','Depreciation, maintenance, licences per unit and day','€/day',15,'n','13'),
 ('module.finance.sbdDay','Self bag drop','Per unit and day','€/day',45,'n','13'),
 ('module.finance.laneDay','Security lane','X-ray, walk-through, trays, per lane and day','€/day',120,'n','13'),
 ('module.finance.egateDay','E-gate','Per unit and day','€/day',35,'n','13'),
 ('module.finance.paxCharge','Passenger service charge','Per departing passenger (airport charges list)','€',14,'n','13'),
 ('module.finance.securityCharge','Security charge','Per departing passenger','€',7,'n','13'),
 ('module.finance.deskHourCharge','Check-in desk rent','Per desk-hour; 0 when the airport is the handler','€',0,'n','13'),
 ('module.finance.shopConcession','Shop concession','Share of shop sales paid to the airport','%',0.2,'pct','13'),
 ('module.finance.foodConcession','Food & drink concession','Share of food and drink sales paid to the airport','%',0.15,'pct','13'),
 ('#','Boarding'),
 ('callReactMax','Reaction to a boarding call','Longest delay before a called party leaves for the gate','min',4,'min','9'),
 ('earlyMax','Going early','How early before boarding the passengers who ignore the call order arrive at the gate','min',15,'min','9'),
 ('crowdOneLine','Gates without a queue: one line','Share of boardings at a gate with no boarding queue where passengers form one loose line down the middle (the rest form one per scanner side)','%',0.40,'pct','9'),
 ('crowdLineLen','Gates without a queue: line length','Length of the loose line from the scanners; whoever does not fit bunches up around its end','m',4.5,'m','9'),
 ('#','Arrivals'),
 ('arrDoorOpen','Doors open','After scheduled arrival','min',3,'min','10'),
 ('deboardRate','Deboarding rate','Passengers leaving the aircraft per minute','/min',18,'permin','10'),
 ('bagFirst','First bag','After scheduled arrival','min',12,'min','10'),
 ('unloadRate','Unloading rate','Bags off the aircraft per minute','/min',25,'permin','10'),
 ('arrBagShare','Arriving parties with bags','','%',0.55,'pct','10'),
 ('arrBagsPerPax','Bags per arriving passenger','For parties with bags','bags',1.15,'n','10'),
 ('pickupSec','Taking bags off the belt','','s',15,'s','10'),
 ('customsSch','Customs stops, Schengen','','%',0.01,'pct','10'),
 ('customsNonSch','Customs stops, non-Schengen','','%',0.06,'pct','10'),
 ('busCap','Bus capacity','Remote stands','people',60,'int','10'),
 ('busRide','Bus ride','Stand to terminal','min',4,'min','10'),
 ('busGap','Buses apart','Shortest time between buses','min',2,'min','10'),
 ('meetShare','Met by welcomers','Arriving parties met','%',0.35,'pct','10'),
 ('meetMax','Most welcomers','For one party','people',3,'int','10'),
 ('meetEarlyMin','Welcomers early, least','Before the party comes out','min',5,'min','10'),
 ('meetEarlyMax','Welcomers early, most','Before the party comes out','min',30,'min','10'),
 ('greetMin','Greeting, shortest','','min',0.5,'min','10'),
 ('greetMax','Greeting, longest','','min',1.5,'min','10'),
 ('#','Operations and reliability'),
 ('staffDelay','Lanes on demand: staff arrive','After the decision to open a lane','min',5,'min','11'),
 ('staffClose','Lanes on demand: close after','Quiet minutes before a lane closes','min',10,'min','11'),
 ('helpPax','Caught by a breakdown','Extra time for staff to finish a passenger by hand','s',120,'s','12'),
 ('sbdGiveUp','Dead bag drop bank','Send waiting people to a staffed desk after','min',8,'min','12'),
 ('#','Reporting'),
 ('bubble','Personal space threshold','Distance to the nearest stranger counted as too close','m',0.9,'m','13'),
 ('densityLimit','Crowding threshold','People per m² counted as crowded','pers/m²',1.0,'pm2','13'),
]
ws=sheet('Global',WID); table(ws,G)

U=[]
UNITS=[('counter.manual','Check-in desk',[('tPax','Time per passenger','s',70,'s'),('tBag','Time per hold bag','s',22,'s'),('tBP','Boarding pass only, per passenger','s',30,'s'),('cv','Variability (CV)','',0.4,'n')]),
 ('counter.sbd','Self bag drop',[('tPax','Time per passenger','s',35,'s'),('tBag','Time per bag','s',45,'s'),('cv','Variability (CV)','',0.4,'n'),('failRate','Transaction fails → to a desk','%',0.07,'pct'),('mtbf','Hours between breakdowns','h',8,'h'),('mttr','Minutes to repair','min',25,'min')]),
 ('kiosk','Bag tag kiosk',[('tPax','Time per passenger','s',25,'s'),('tBag','Time per tag','s',22,'s'),('cv','Variability (CV)','',0.35,'n'),('failRate','Transaction fails → to a desk','%',0.03,'pct'),('mtbf','Hours between breakdowns','h',12,'h'),('mttr','Minutes to repair','min',15,'min')]),
 ('apv','APV gate (boarding pass control)',[('tPax','Time per person','s',7,'s'),('cv','Variability (CV)','',0.3,'n'),('failRate','Scan rejected','%',0.04,'pct'),('tFail','Extra time when rejected','s',25,'s'),('mtbf','Hours between breakdowns','h',16,'h'),('mttr','Minutes to repair','min',10,'min')]),
 ('security','Security lane',[('tPax','Time per person','s',22,'s'),('cv','Variability (CV)','',0.5,'n'),('failRate','Extra search','%',0.10,'pct'),('tFail','Extra search time','s',60,'s'),('tAfter','Repacking after (mean)','s',40,'s'),('mtbf','Hours between breakdowns','h',30,'h'),('mttr','Minutes to repair','min',30,'min')]),
 ('passport-eu','Passport booth, EU only',[('tPax','Time per person','s',30,'s'),('cv','Variability (CV)','',0.4,'n'),('failRate','Problem','%',0.01,'pct'),('tFail','Extra time','s',120,'s')]),
 ('passport','Passport booth, all passports',[('tPax','Time per EU passport holder','s',35,'s'),('tPax2','Time per non-EU passport holder','s',75,'s'),('cv','Variability (CV)','',0.5,'n'),('failRate','Problem','%',0.02,'pct'),('tFail','Extra time','s',120,'s')]),
 ('egate','E-gate',[('tPax','Time per person','s',16,'s'),('cv','Variability (CV)','',0.3,'n'),('failRate','Fails → to a booth','%',0.08,'pct'),('mtbf','Hours between breakdowns','h',10,'h'),('mttr','Minutes to repair','min',20,'min')]),
 ('gate','Boarding gate',[('tPax','Scan per person','s',7,'s'),('cv','Variability (CV)','',0.35,'n'),('positions','Scanners per gate','',2,'int')]),
 ('oneway','One-way gate (arrivals)',[('tPax','Time per person','s',2.5,'s'),('cv','Variability (CV)','',0.3,'n'),('mtbf','Hours between breakdowns','h',40,'h'),('mttr','Minutes to repair','min',10,'min')]),
 ('customs','Customs desk',[('tPax','Time per stopped party member','s',150,'s'),('cv','Variability (CV)','',0.6,'n')]),
 ('carousel','Baggage carousel',[('feedRate','Bags onto the belt per minute','/min',22,'permin'),('maxFlights','Flights at once','',2,'int')]),
]
for key,name,ps in UNITS:
    U.append(('#',name))
    for p,meaning,unit,d,fmt in ps:
        u={'s':'s','%':'%','h':'h','min':'min','/min':'/min','':''}[unit]
        U.append((f'unit.{key}.{p}',f'{name}: {meaning[0].lower()+meaning[1:]}',meaning,u,d,fmt,'5, 12' if p in('mtbf','mttr') else '5'))
ws=sheet('Units',WID); table(ws,U)
c=ws['A1']; c.comment=Comment('Values apply to every unit of that kind in the layout. Single units can still be changed in the simulator (Operations).','Simulator')

V=[('#','Venue types'),
 ('venue.shop.capacity','Shop capacity','People inside at once','people',30,'int','8'),('venue.shop.dwellMin','Shop stay, shortest','','min',5,'min','8'),('venue.shop.dwellMax','Shop stay, longest','','min',15,'min','8'),('venue.shop.spend','Shop spend','Per person who enters','€',20,'n','8'),
 ('venue.food.capacity','Café / restaurant capacity','Seats','people',60,'int','8'),('venue.food.dwellMin','Café stay, shortest','','min',15,'min','8'),('venue.food.dwellMax','Café stay, longest','','min',35,'min','8'),('venue.food.spend','Café spend','Per person who enters','€',14,'n','8'),
 ('venue.toilet.capF','Toilets, ladies\' places','Cubicles on the ladies\' side (people inside at once)','people',5,'int','8'),('venue.toilet.capM','Toilets, gents\' places','Cubicles and urinals on the gents\' side','people',5,'int','8'),('venue.toilet.dwellMin','Toilet visit, shortest','','min',2,'min','8'),('venue.toilet.dwellMax','Toilet visit, longest','','min',5,'min','8'),
 ('venue.lounge.capacity','Lounge capacity','','people',120,'int','8'),
]
PERS=[('business','Business traveller',0.4,0.9,0.8,1.4,0.8),('leisure','Holidaymaker',1,1,1,1,1),('shopper','Keen shopper',2.6,1,1,1.7,1.4),('budget','Budget traveller',0.35,0.45,1,0.5,0.8),('anxious','Nervous flyer',0.3,0.5,1.5,0.7,0.7),('family','Family with children',0.8,1.5,1.9,1.3,1.1)]
V.append(('#','Passenger types: multipliers on the base rates (1 = average)'))
for k,n,sh,fo,to,sp,dw in PERS:
    for p,lab,v in [('shop','shopping',sh),('food','food',fo),('toilet','toilet',to),('spend','spend',sp),('dwell','time inside',dw)]:
        V.append((f'persona.{k}.{p}',f'{n}: {lab}','Multiplier','×',v,'n','8'))
ws=sheet('Venues',WID); table(ws,V)

T=[('#','Target waits (the simulator reports the share of parties within the target and the 95th percentile)')]
for k,n,v in [('manual','Check-in desk',20),('bp','Boarding pass desk',15),('sbd','Self bag drop',10),('kiosk','Bag tag kiosk',5),('apv','APV',5),('security','Security',10),('egate','E-gates',5),('passport-eu','Passport, EU booths',10),('passport','Passport, all booths',15),('board','Boarding',15),('oneway','One-way gate',3),('customs','Customs',10),('claim','Waiting for bags',15)]:
    T.append((f'targets.{k}',n,'Longest acceptable wait in the queue','min',v,'min','11, 13'))
ws=sheet('Targets',WID); table(ws,T)

# ------------------------------------------------ Airlines: one column per airline
AL=[('loadFactor','Load factor','%',0.80,'pct'),('showMean','Arrival before departure, mean (blank = global)','min',None,'min'),('showSd','Arrival spread (blank = global)','min',None,'min'),('ciOpen','Check-in opens (blank = global)','min',None,'min'),('ciClose','Check-in closes (blank = global)','min',None,'min'),
 ('ciAlloc','Check-in desks: "airline" (shared) or "flight" (given to each flight)','',"airline",'text'),('ciDesks','Desks per flight (when given to each flight)','',2,'int'),
 ('sbd','Uses self bag drop (yes/no)','','no','text'),('sbdShare','Parties with bags using SBD','%',0,'pct'),('etagShare','SBD users with an e-tag (no kiosk)','%',0,'pct'),
 ('bagless','Parties without hold bags','%',0.30,'pct'),('bagsPerPax','Hold bags per passenger with bags','bags',1.1,'n'),('bpShare','Bagless parties needing a boarding pass at a desk','%',0.10,'pct'),('euShare','EU passport holders','%',0.70,'pct'),('loungeShare','Lounge access','%',0.06,'pct'),
 ('boardModel','Boarding: "free", "groups" or "zones"','','groups','text'),('groups','Boarding groups / zones','',3,'int'),('priorityShare','Priority passengers (board first; use priority-only desks, fast track, lounges)','%',0.10,'pct'),('callInterval','Time between group calls','min',4,'min'),
 ('boardStart','Boarding starts before departure','min',35,'min'),('boardClose','Gate closes before departure','min',15,'min'),('strict','Early passengers sent back (yes/no)','','no','text'),('ignoreShare','Passengers ignoring the call order','%',0.25,'pct')]
ws=sheet('Airlines',[22,50,8,12,14,14,14,14,14,14,40])
header(ws,1,['Key','Parameter','Unit','Default','Airline 1','Airline 2','Airline 3','Airline 4','Airline 5','Airline 6','Source / note'])
ws.cell(row=2,column=1,value='code').font=BB; ws.cell(row=2,column=2,value='Airline code as in the flight schedule (e.g. JP, LH) →').font=BB
for k in range(5,11): c=ws.cell(row=2,column=k); c.fill=YEL; c.border=BOX; c.font=BB
ws.cell(row=2,column=11).fill=YEL
for i,(k,n,u,d,fmt) in enumerate(AL):
    r=3+i
    for j,v in enumerate([k,n,u,d]):
        c=ws.cell(row=r,column=j+1,value=v); c.font=BLUE if j==3 else B; c.border=BOX; c.alignment=WR
    ws.cell(row=r,column=4).number_format=FMT[fmt]
    for k2 in range(5,12):
        c=ws.cell(row=r,column=k2); c.fill=YEL; c.border=BOX; c.number_format=FMT[fmt] if k2<11 else '@'; c.font=B
ws.freeze_panes='E3'
ws.cell(row=4+len(AL),column=1,value='One column per airline. Leave a cell empty to use the Default column (or, where the default is blank, the Global sheet).').font=Font(name=ARIAL,italic=True,size=9,color='5B6672')

# ------------------------------------------------ Questions
Q=['Show-up profile: how early do passengers arrive before departure, per airline type (network, low-cost, charter) and time of day? Is one normal distribution good enough, or do we need the measured curve?',
'Process times per unit at our airport: check-in per passenger and per bag, SBD, kiosk, APV, security per passenger, passport EU and non-EU, e-gates, boarding scan. Mean and spread (or raw timestamps).',
'Security: share of passengers needing an extra search and how long it takes; repacking time; lanes with one or two divest positions; is one lane = one x-ray?',
'SBD and e-gate failure rates per transaction, and what happens to the passenger (agent at the unit, or sent to a desk).',
'Breakdowns: per machine type, how often it fails and how long a repair takes (maintenance logs).',
'Party sizes, bags per passenger, trolley use and bagless share, per airline or season.',
'Desk allocation rules: which airlines use dedicated per-flight desks, how many per aircraft size, how long before departure desks open and close.',
'Security staffing practice: who decides to open a lane, at what queue length, how long until it is open, minimum lanes at quiet times.',
'Boarding: actual boarding start and gate close per airline, group calling practice, how many passengers come before their group is called.',
'Airside behaviour: dwell times and conversion in shops and food outlets (spend per passenger), toilet use.',
'Arrivals: deboarding rate per stand type, bus capacity and cycle, first bag and last bag times per handler, customs stop rates.',
'Well-wishers and welcomers: how many people accompany or meet passengers.',
'Targets: our service level targets per check (and whether they apply to the 95th percentile or the mean).',
'Missing processes that matter here: transfer passengers, oversize baggage, PRM assistance, fast track, staff and crew security, outbound passport for specific routes.']
ws=sheet('Questions',[5,70,50,30,18,12])
header(ws,1,['#','Question','Answer','Source','Answered by','Date'])
for i,q in enumerate(Q):
    r=i+2
    for j,v in enumerate([i+1,q]): c=ws.cell(row=r,column=j+1,value=v); c.font=B; c.alignment=WR; c.border=BOX
    for k in range(3,7): c=ws.cell(row=r,column=k); c.fill=YEL; c.border=BOX; c.alignment=WR; c.font=B
    ws.cell(row=r,column=6).number_format='dd.mm.yyyy'
    ws.row_dimensions[r].height=58
ws.freeze_panes='C2'
for w in wb.worksheets:
    w.sheet_view.zoomScale=110
    w.page_setup.orientation='landscape'; w.page_setup.paperSize=9; w.page_setup.fitToWidth=1; w.page_setup.fitToHeight=0; w.sheet_properties.pageSetUpPr.fitToPage=True
out=f'PaxTwin parameters v{VER}.xlsx'; wb.save(out); print(out)
