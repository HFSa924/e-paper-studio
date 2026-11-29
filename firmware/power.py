"""Integrate a measured discharge cycle, time_s,current_mA, at battery terminals."""
import argparse,csv,math
p=argparse.ArgumentParser(description=__doc__)
p.add_argument('trace')
p.add_argument('--capacity-mah',type=float,default=1100)
args=p.parse_args()
with open(args.trace) as stream:
    samples=[(float(r['time_s']),float(r['current_mA'])) for r in csv.DictReader(stream)]
if not math.isfinite(args.capacity_mah) or args.capacity_mah<=0 or len(samples)<2 or not all(
        math.isfinite(t) and math.isfinite(i) and i>=0 for t,i in samples):
    p.error('expected positive capacity and at least two finite discharge samples')
charge=0
for (a,i),(b,j) in zip(samples,samples[1:]):
    if b<=a: p.error('sample times must increase')
    charge+=(b-a)*(i+j)/7200
if charge<=0: p.error('zero measured charge')
mean=charge*3600/(samples[-1][0]-samples[0][0])
print(f'Measured {charge:.4f} mAh, mean {mean:.3f} mA. Repeating this cycle with '
      f'{args.capacity_mah:g} usable mAh gives {args.capacity_mah/mean/24:.2f} days.')
