import apple from '../assets/diet/apple.jpg'
import banana from '../assets/diet/banana.jpg'
import beef from '../assets/diet/beef.jpg'
import broccoli from '../assets/diet/broccoli.jpg'
import chicken from '../assets/diet/chicken.jpg'
import corn from '../assets/diet/corn.jpg'
import cucumber from '../assets/diet/cucumber.jpg'
import customCover from '../assets/diet/custom.jpg'
import egg from '../assets/diet/egg.jpg'
import milk from '../assets/diet/milk.jpg'
import mushroom from '../assets/diet/mushroom.jpg'
import oatmeal from '../assets/diet/oatmeal.jpg'
import pepper from '../assets/diet/pepper.jpg'
import quinoa from '../assets/diet/quinoa.jpg'
import rice from '../assets/diet/rice.jpg'
import salmon from '../assets/diet/salmon.jpg'
import soyMilk from '../assets/diet/soy-milk.jpg'
import sweetPotato from '../assets/diet/sweet-potato.jpg'
import tofu from '../assets/diet/tofu.jpg'
import yogurt from '../assets/diet/yogurt.jpg'

/** 参考食谱封面。放进小程序包，打开详情时不再等网络。 */
export const DIET_LOCAL_COVER = customCover

/** 参考食谱三日轮换里有照片的食材。没有照片的仍走首字占位。 */
export const DIET_LOCAL_THUMBS: Record<string, string> = {
  apple,
  banana,
  beef,
  broccoli,
  chicken,
  corn,
  cucumber,
  egg,
  milk,
  mushroom,
  oatmeal,
  pepper,
  quinoa,
  rice,
  salmon,
  'soy-milk': soyMilk,
  'sweet-potato': sweetPotato,
  tofu,
  yogurt,
}
