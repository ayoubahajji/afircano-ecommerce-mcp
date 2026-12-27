#!/usr/bin/env python3
"""Instantiate the saved YouCan template. Usage: build_page.py CONFIG.json OUTPUT.json.
Required config: product_id (UUID), slug, name, offer_label, price_fcfa,
images {hero,benefits,use,offer}, faq [{question,answer}].
Optional: hook, accent_color, footer_note. Generates JSON only; import using YouCan UI.
"""
import argparse, json, re, uuid
from pathlib import Path
from html import escape
from urllib.parse import urlparse

def main():
    p=argparse.ArgumentParser(description=__doc__);p.add_argument('config',type=Path);p.add_argument('output',type=Path);a=p.parse_args()
    c=json.loads(a.config.read_text());required=['product_id','slug','name','offer_label','price_fcfa','images','faq']
    for key in required:
        if key not in c:p.error('Missing config field: '+key)
    try:uuid.UUID(c['product_id'])
    except (ValueError,TypeError,AttributeError):p.error('product_id must be an observed product UUID.')
    if not re.fullmatch(r'[a-z0-9]+(?:-[a-z0-9]+)*',c['slug']):p.error('slug must contain lowercase letters, digits and hyphens.')
    if not isinstance(c['price_fcfa'],int) or isinstance(c['price_fcfa'],bool) or c['price_fcfa']<=0:p.error('price_fcfa must be a positive integer.')
    for key in ['hero','benefits','use','offer']:
        u=c['images'].get(key,'');parsed=urlparse(u)
        if parsed.scheme!='https' or not parsed.netloc:p.error('Missing HTTPS hosted image: '+key)
    accent=c.get('accent_color','#087A88')
    if not re.fullmatch(r'#[0-9A-Fa-f]{6}',accent):p.error('accent_color must be a six-digit hex color.')
    page=json.loads((Path(__file__).resolve().parent/'youcan-page-template.json').read_text())
    prefix='PBS-'+c['slug'];raw=json.dumps(page).replace('PBS-afircano',prefix).replace('#087A88',accent);page=json.loads(raw)
    currency=escape(str(c.get("currency_label","FCFA")));brand=escape(str(c.get("brand","AFIRCANO")));price=f"{c['price_fcfa']:,}".replace(',',' ');name=escape(str(c['name']));offer=escape(str(c['offer_label']));hook=escape(str(c.get('hook','Votre commande, en toute simplicité.')))
    images=page['sections']
    for section,key in zip([s for s in images if s['name']=='image'],['hero','benefits','use','offer']):section['blocks']['parameters']['image']=c['images'][key]
    for section in images:
        if section['name']=='link-button':section['blocks']['parameters']['content']=f'<strong>Je commande • {price} {currency}</strong>';section['label']='Commander '+c['name']
    checkout=next(s for s in images if s['name']=='express-checkout-form');params=checkout['blocks']['parameters'];params['product-id']=c['product_id'];params['button-text']=f'JE COMMANDE • {price} {currency}'
    params['express-checkout-form-header']=f'<div style="text-align:center;color:#082233"><p style="font-weight:800;letter-spacing:2px;color:{accent}">{brand} • {name}</p><h2 style="font-size:27px;margin:10px 0">{hook}</h2><p style="font-size:19px;line-height:1.6"><strong>{offer} • {price} {currency}</strong><br>Livraison comprise. Paiement à la réception.</p></div>'
    if not isinstance(c['faq'],list) or not c['faq']:p.error('faq must contain at least one question/answer.')
    faq=''
    for entry in c['faq']:
        if not isinstance(entry,dict) or not all(k in entry for k in ['question','answer']):p.error('Each FAQ item needs question and answer.')
        faq+=f"<h3>{escape(str(entry['question']))}</h3><p>{escape(str(entry['answer']))}</p>"
    htmls=[s for s in images if s['name']=='html-editor'];htmls[0]['blocks']['parameters']['htmlText']=f'<div style="padding:30px 22px;background:#F4FAFB;color:#082233;line-height:1.7;font-size:16px;text-align:left"><h2 style="font-size:27px">Les réponses avant votre commande.</h2>{faq}</div>'
    note=escape(str(c.get('footer_note','Paiement à la réception • Confirmation par téléphone')))
    htmls[-1]['blocks']['parameters']['htmlText']=f'<div style="padding:22px 20px 100px;text-align:center;color:#082233;line-height:1.7"><strong>{brand} • {name}</strong><br>{offer} • {price} {currency} • Livraison comprise<br>{note}</div>'
    page['settings']['page-product-ids']=[c['product_id']]
    if '__' in json.dumps(page):p.error('Unresolved template placeholders remain.')
    a.output.parent.mkdir(parents=True,exist_ok=True);a.output.write_text(json.dumps(page,ensure_ascii=False,indent=2)+'\n');print(a.output)

if __name__=='__main__':main()
