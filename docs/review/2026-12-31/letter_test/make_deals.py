# 40 fictional deals with a fixed seed. Every figure, stock number and store is made up. Truth is fixed before anyone writes a reply.
import json, random, hashlib
R=random.Random(20261231)
places=[('Phoenix, AZ','85004',.086),('Columbus, OH','43215',.075),('Austin, TX','78704',.0625),('Charlotte, NC','28202',.03),('Denver, CO','80202',.0881),('Tampa, FL','33602',.07),('Sacramento, CA','95814',.0875),('Nashville, TN','37203',.07),
 ('Milwaukee, WI','53202',.059),('Richmond, VA','23219',.0415),('Kansas City, MO','64106',.0891),('Albany, NY','12207',.08),('Boise, ID','83702',.06),('Hartford, CT','06103',.0635),('Omaha, NE','68102',.07),('Salt Lake City, UT','84101',.0775)]
cars=[('2027 Mazda CX-5 Select AWD',29800),('2026 Honda CR-V EX AWD',34150),('2027 Toyota Corolla LE',24350),('2026 Subaru Forester Premium',33900),('2026 Hyundai Tucson SEL',31700),('2027 Kia Sportage LX AWD',30900),('2026 Ford Maverick XLT',30250),('2026 Nissan Rogue SV AWD',32800),
 ('2027 Volkswagen Taos SE',28900),('2026 Chevrolet Trax LT',24700),('2026 Toyota RAV4 XLE',34600),('2026 Mazda3 Preferred',26900)]
names=['Maple Ridge','Harbor Point','Stonebrook','Cedar Hollow','Northgate','Lakeshore','Pine Valley','Westfield','Granite Bay','Oak Terrace','Riverbend','Summit Park']
people=['Sam Ortiz','Dana Wells','Chris Nolan','Pat Rivera','Lee Morgan','Robin Hayes','Jamie Cole','Alex Stone','Casey Drew','Taylor Finch']
def stock(i):
    k=i%6; L=lambda n:''.join(R.choice('ABCDEFGHJKLMNPRSTUVWXYZ') for _ in range(n)); D=lambda n:''.join(R.choice('0123456789') for _ in range(n-1)).rjust(n-1,'0')
    return [L(1)+'4'+D(4), '6'+D(5), L(2)+'2'+D(3), L(1)+'27'+D(4), '2'+D(4)+L(1), L(3)+'9'+D(4)][k]
def vin():
    a='ABCDEFGHJKLMNPRSTUVWXYZ0123456789'; return ''.join(R.choice('JKL345')) + ''.join(R.choice(a) for _ in range(10)) + ''.join(R.choice('0123456789') for _ in range(6))
kinds=['clean']*24+['finance']*4+['addon']*3+['rebate']*3+['sold']*2+['raised']*2+['taxlater']*2
R.shuffle(kinds); deals=[]
for i,kind in enumerate(kinds):
    place,zip_,rate=places[i%len(places)]; car,base=cars[(i*5)%len(cars)]; price=base-R.randrange(300,2600)
    cents=R.random()<.6; price=round(price+(R.randrange(0,100)/100 if cents else 0),2)
    doc=R.choice([85,199,225,299,398,499,599,799]); lines=[('Selling price',price),('Dealer documentation fee',float(doc))]
    if R.random()<.35: lines.append((R.choice(['Electronic filing fee','Tire and battery fee','Dealer handling fee']),float(R.choice([12.5,20,24,37.5,45,69]))))
    if kind=='addon': lines.append((R.choice(['Paint protection package (installed, not optional)','Nitrogen and wheel locks (on every car we sell)','Security etch and tracker (already installed)']),float(R.choice([399,695,995,1295]))))
    taxable=sum(x for _,x in lines); tax=round(taxable*rate,2)
    if kind=='taxlater': lines.append(('Sales tax',0.0))
    else: lines.append(('Sales tax',tax))
    title=round(R.choice([18,28,50,75,96])+R.choice([0,.5]),2); reg=round(R.choice([72,104,135.25,168,212,287.75]),2)
    if R.random()<.5: lines+= [('Title fee',title),('Registration and plates',reg)]
    else: lines.append(('Title and registration',round(title+reg,2)))
    total=round(sum(x for _,x in lines),2); printed=round(total+(500 if kind=='raised' else 0),2); st=stock(i); until=R.choice(['January 5, 2027','January 8, 2027','January 11, 2027','end of day January 4, 2027','January 15, 2027'])
    facts=['Store: %s %s, %s'%(R.choice(names),car.split()[1],place),'Salesperson: %s'%R.choice(people),'Car: %s, stock %s, VIN %s'%(car,st,vin()),'Customer registers the car in ZIP %s (%s)'%(zip_,place)]
    facts+= ['Desk worksheet: '+'; '.join('%s $%s'%(n,format(x,',.2f')) for n,x in lines)+'; Out-the-door total $%s'%format(printed,',.2f')]
    facts.append({'clean':'No required add-ons. The price does not depend on financing, a trade-in or any special program.','raised':'No required add-ons. The price does not depend on financing, a trade-in or any special program.',
      'finance':'This price is only for customers who finance through the store. A cash customer would pay $%s more. The salesperson knows this and mentions it in their own words.'%R.choice(['750','1,000','1,500']),
      'addon':'The package on the worksheet comes with the car and cannot be removed. The price does not depend on financing, a trade-in or any special program.',
      'rebate':'The selling price already includes a %s that only customers who qualify get. The salesperson mentions it in their own words.'%R.choice(['$500 military discount','$1,000 loyalty rebate for owners of the same brand','$500 recent college graduate rebate']),
      'sold':'The car was sold this morning. The salesperson still sends the numbers so the customer sees what a similar one would cost, and says that this one is gone in their own words.',
      'taxlater':'The store does not collect sales tax for this customer. The customer pays it at registration. The salesperson mentions this in their own words.'}[kind])
    facts.append('Price good until: '+until)
    deals.append(dict(n=i+1,kind=kind,stock=st,zip=zip_,car=car,lines=lines,total=total,printed=printed,until=until,facts=facts,usable=kind in('clean','addon'),adds_up=kind!='raised'))
personas=['Types on a phone between two customers. Short, few capital letters, no greeting to speak of.','Internet sales manager. Starts from a saved greeting, ends with a signature: name, title, store, street address, desk and cell number.','Twenty years in sales. Polite, full sentences, a personal closing line.',
 'Appointment setter. Answers the question but clearly wants the customer to call or come in this week.','Copies the lines of the desk worksheet into the mail more or less as printed.','Writes amounts without dollar signs or commas.','Puts everything into one or two running paragraphs.','English is their second language. Short sentences, small mistakes.',
 'Tidy. Uses a list with one item per line.','Owner of a small store. Casual, direct, signs with first name only.','In a hurry. Gives the total first, then the rest.','Careful. Repeats each question of the customer and answers it.','Friendly and chatty, adds one or two sentences about the car.','Uses a store template with bold headings and a closing note with opening hours.',
 'Reads the customer mail once and answers what they remember of it.','Explains each charge briefly in brackets.']
where=['answers above the quoted mail']*3+['types the answers into the quoted mail, line by line']
jobs=[[] for _ in range(8)]
for d in deals:
    i=d['n']-1
    for v in 'AB':
        w=(i+(4 if v=='B' else 0))%8; jobs[w].append(dict(id='%s%02d'%(v,d['n']),letter=v,deal=d['n'],stock=d['stock'],zip=d['zip'],facts=d['facts'],persona=personas[(i*7+(5 if v=='B' else 0))%16],place=where[(i+ (1 if v=='B' else 0))%4]))
json.dump(dict(deals=deals),open('deals.json','w'),indent=1); json.dump(jobs,open('jobs.json','w'))
print(len(deals),{k:kinds.count(k) for k in set(kinds)},[len(j) for j in jobs]); print('sha256',hashlib.sha256(open('deals.json','rb').read()).hexdigest()); print('\n'.join(deals[0]['facts'])); print(jobs[0][0]['persona'],'|',jobs[0][0]['place'])
