"""Joins shots into one contact sheet: sheet.py out cols name..."""
import sys
from PIL import Image
out,cols,*n=sys.argv[1:]; cols=int(cols); a=[Image.open(f'shots/{k}.png').convert('RGB') for k in n]; w=max(i.width for i in a); h=max(i.height for i in a)
o=Image.new('RGB',(w*cols,h*-(-len(a)//cols)))
for i,m in enumerate(a): o.paste(m,(i%cols*w,i//cols*h))
o.save(f'shots/{out}.png')
