import { useId } from 'react';
import Svg, { Circle, Rect, Defs, Ellipse, G, LinearGradient, Path, Stop } from 'react-native-svg';

// A vector version for native screens and browsers without a graphics context.
export type ArtVariant = 'seedling' | 'farmer' | 'customer';
export default function SeedlingArt({ variant='seedling' }: {variant?:ArtVariant}) {
  const id = useId().replace(/[^\w]/g,'');
  const fill = (name:string) => 'url(#' + id + name + ')';
  if (variant !== 'seedling') return <Svg width="100%" height="100%" viewBox="0 0 320 360" aria-hidden>
    {variant === 'customer' ? <>
      <Path d="M58 175 C58 4 262 4 262 175" stroke="#ce8745" strokeWidth="13" fill="none"/>
      <Path d="M60 179 Q0 35 104 147 Q136 43 156 160 Q193 44 207 157 Q318 39 263 187" fill="#76a642"/>
      {['#ef7827','#e63d23','#ffb735'].map((color,i)=><Circle key={color} cx={88+i*72} cy={162-i*3} r="43" fill={color}/>)}
      <Path d="M31 170 H289 L255 277 Q160 301 65 277Z" fill="#b56939"/>
      {[0,1,2,3,4,5].map(i=><Path key={i} d={'M'+(31+i*6)+' '+(170+i*21)+' q'+(129-i*6)+' 26 '+(258-i*12)+' 0'} stroke="#f0b671" strokeWidth="11" fill="none"/>)}
    </> : <>
      <Path d="M41 261 V134 L160 36 L279 134 V261Z" fill="#84c8c0" fillOpacity=".27" stroke="#ca8a55" strokeWidth="10"/>
      <Path d="M35 138 L160 36 L285 138 M42 140 H278 M160 42 V255" stroke="#e3b578" strokeWidth="8" fill="none"/>
      {[91,160,228].map(x=><G key={x} transform={'translate('+x+' 232)'}>
        <Path d="M0 0 Q-74 -104 -12 -58 Q0 -140 14 -55 Q74 -109 0 0" fill="#86b549"/>
        <Path d="M0 0 Q-61 -69 0 -36 Q61 -69 0 0" fill="#44833c"/>
        <Circle cx="-10" cy="-49" r="11" fill="#eb5e39"/>
      </G>)}
      <Rect x="29" y="229" width="262" height="56" rx="9" fill="#a65838"/>
      <Rect x="23" y="223" width="274" height="20" rx="7" fill="#e7a865"/>
    </>}
  </Svg>;
  return <Svg width="100%" height="100%" viewBox="0 0 320 360" aria-hidden>
    <Defs>
      <LinearGradient id={id+'clay'} x1="0%" y1="0%" x2="100%" y2="15%">
        <Stop offset="0" stopColor="#ae502e"/><Stop offset=".27" stopColor="#eea072"/>
        <Stop offset=".76" stopColor="#c5673d"/><Stop offset="1" stopColor="#813c2b"/>
      </LinearGradient>
      <LinearGradient id={id+'leaf'} x1="0%" y1="0%" x2="100%" y2="90%">
        <Stop offset="0" stopColor="#c3d758"/><Stop offset=".55" stopColor="#6ea244"/><Stop offset="1" stopColor="#1c5537"/>
      </LinearGradient>
    </Defs>
    <Path d="M79 236 L96 319 Q160 353 224 319 L241 236Z" fill={fill('clay')}/>
    {Array.from({length:15},(_,i)=><Path key={i} d={`M${160+10*(i-7)} 252 l${(7-i)*2} ${76-Math.abs(i-7)*1.8}`} stroke="#85331f" strokeWidth="3" opacity=".33" />)}
    <Ellipse cx="160" cy="229" rx="82" ry="21" fill="#613925" stroke={fill('clay')} strokeWidth="13"/>
    <Path d="M160 226 Q147 167 161 76" fill="none" stroke="#557234" strokeWidth="7"/>
    {[[160,122,23,1.12],[156,137,-42,1.23],[156,162,61,1.3],[155,187,-72,1.42],[155,202,85,1.31],[156,212,-93,1.04],[155,166,-21,.85]].map(([x,y,a,s],i)=>
      <G key={i} transform={`translate(${x} ${y}) rotate(${a}) scale(${s})`}>
        <Path d="M0 0 C-43 -16 -29 -69 0 -90 C32 -69 39 -18 0 0Z" fill={fill('leaf')}/>
        <Path d="M0 0 Q-6 -40 0 -90 Q-3 -38 0 0Z" fill="#d9de84"/>
        <Path d="M0 0 C32 -13 43 -56 0 -90 Q-7 -42 0 0" fill="#21492b" opacity=".28"/>
      </G>)}
  </Svg>;
}
